"""One admission queue for every use of a configured StashBox source."""

from collections import defaultdict
from contextlib import contextmanager
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import json
import math
import threading
import time

from clients import Box, HTTPFailure
from store import endpoint, encode


class Queue:
    def __init__(self):
        self.condition = threading.Condition()
        self.pending = []
        self.busy = False

    @contextmanager
    def slot(self, interactive):
        entry = (not interactive, object())
        with self.condition:
            self.pending.append(entry)
            # Python's stable min preserves FIFO within each priority.
            self.condition.wait_for(lambda: not self.busy and min(self.pending, key=lambda x: x[0]) is entry)
            self.pending.remove(entry)
            self.busy = True
        try:
            yield
        finally:
            with self.condition:
                self.busy = False
                self.condition.notify_all()


# The packaged runtime owns an exclusive process lock. Deadlines also survive
# worker replacement. Never hold a SQLite transaction while waiting or fetching.
_queues = defaultdict(Queue)
_schemas = defaultdict(threading.Lock)


def retry_seconds(value):
    try:
        seconds = float(value)
        if math.isfinite(seconds):
            return max(0, seconds)
    except (TypeError, ValueError):
        try:
            return max(0, parsedate_to_datetime(value).timestamp() - time.time())
        except (TypeError, ValueError, OverflowError):
            pass
    return 0


def request(store, source, call, interactive=False, limit=0):
    with pace(store, source, limit, interactive):
        return call()


@contextmanager
def pace(store, source, limit=0, interactive=False):
    with _queues[source].slot(interactive):
        key = 'rate:' + source
        pause = 'pause:' + source
        spacing = max(3, store.meta('request_interval', 1), 60 / limit if limit and limit > 0 else 0) + 0.05
        now = time.time()
        wait = max(store.meta(pause, 0), store.meta(key, 0) + spacing) - now
        # Do not tie up Stash's task queue on long server cooldowns.
        if wait > 15 or (store.meta(pause, 0) > now + 5 and not interactive):
            raise HTTPFailure(429, str(math.ceil(wait)))
        if wait > 0:
            time.sleep(wait)
        with store.db:
            store.set_meta(key, time.time())
        try:
            yield
        except HTTPFailure as exc:
            delay = retry_seconds(exc.retry_after)
            if exc.status == 429 or delay:
                delay = delay or 60
                with store.db:
                    store.set_meta(pause, time.time() + delay)
                exc.retry_after = str(math.ceil(delay))
            raise


def configuration(store, stash, source):
    row = store.one('SELECT endpoint FROM sources WHERE id=?', (source,))
    if row:
        for config in stash.boxes():
            if endpoint(config['endpoint']) == row['endpoint']:
                rate = config.get('max_requests_per_minute') or 20
                if rate != store.meta('limit:' + source):
                    with store.db:
                        store.set_meta('limit:' + source, rate)
                return config
    raise ValueError('Source is no longer configured in Stash')


def box_for(store, stash, source, interactive=False):
    config = configuration(store, stash, source)
    limit = config.get('max_requests_per_minute') or 0
    return Box(config, lambda call: request(store, source, call, interactive, limit))


def capabilities(store, source, box):
    with _schemas[source]:
        return _schema(store, source, box)


def _schema(store, source, box):
    row = store.one('SELECT capabilities FROM sources WHERE id=?', (source,))
    if row and row['capabilities'] and store.meta('schema:' + source, 0) > time.time() - 86400:
        return json.loads(row['capabilities'])
    result = box.capabilities()
    with store.db:
        store.db.execute('UPDATE sources SET capabilities=? WHERE id=?', (encode(result), source))
        store.set_meta('schema:' + source, time.time())
    return result


def describe_delay(seconds):
    return datetime.fromtimestamp(seconds, timezone.utc).strftime('%Y-%m-%d %H:%M UTC')
