import { createElement, Fragment, useState } from '@shared/stash';
import { libraryIcon } from '@shared/browser';
import { GenderIcon } from '@shared/filters';
import { CoappearanceGenders } from '../scenes/CoappearanceGenders';
import { safeUrl } from '../scenes/metadata';
import type { useExplore } from './useExplore';
import './performers.css';

type Person = {
  id: string;
  name: string;
  gender: string;
  portrait?: string;
  scenes: string[];
};

function Portrait({ person }: { person: Person }) {
  const [failed, setFailed] = useState('');
  const src = safeUrl(person.portrait);
  return (
    <span className="sc-portrait">
      {src && failed !== src ? (
        <img
          loading="lazy"
          decoding="async"
          src={src}
          referrerPolicy="no-referrer"
          alt=""
          onError={() => setFailed(src)}
        />
      ) : (
        <span aria-hidden>
          {person.name
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => Array.from(w)[0])
            .join('')
            .toUpperCase() || libraryIcon('performer', 36)}
        </span>
      )}
    </span>
  );
}

export function Performers({
  explore,
  genders,
}: {
  explore: ReturnType<typeof useExplore>;
  genders: string[];
}) {
  const { data, openCatalog, location, change } = explore;
  const { search = '', genders: selected = [] } = location;
  const people: Person[] = data.people;
  const term = search.trim().toLocaleLowerCase();
  const matches = people
    .map((person, index) => ({ person, rank: index + 1 }))
    .filter(
      ({ person }) =>
        (!selected.length || selected.includes(person.gender)) &&
        person.name.toLocaleLowerCase().includes(term),
    );
  return (
    <>
      <div className="sc-list-controls sc-people-controls">
        <div className="sc-people-search">
          {libraryIcon('search', 16)}
          <input
            type="search"
            className="form-control"
            value={search}
            placeholder="Find a performer…"
            aria-label="Find a performer"
            onChange={(e) => change({ search: e.target.value, top: 0 })}
          />
        </div>
        <CoappearanceGenders
          labelPrefix="Performer"
          genders={[...genders, ...people.map((p) => p.gender)]}
          selected={selected}
          onChange={(genders) => change({ genders, top: 0 })}
        />
        <strong className="sc-scene-count" role="status">
          {matches.length} {matches.length === 1 ? 'performer' : 'performers'}
        </strong>
      </div>
      <ol className="sc-performer-grid">
        {matches.map(({ person, rank }) => (
          <li key={person.id} value={rank}>
            <button
              type="button"
              className="sc-appearances"
              aria-label={
                person.name +
                ', ' +
                person.scenes.length +
                (person.scenes.length === 1 ? ' appearance' : ' appearances')
              }
              onClick={() => change({ appearances: { id: person.id, name: person.name }, top: 0 }, true)}
            >
              <Portrait person={person} />
              <span className="sc-people-rank">#{rank}</span>
              <span className="sc-person-name">
                <GenderIcon gender={person.gender} />
                {person.name}
              </span>
              <span className="sc-person-count">
                {libraryIcon('scene', 15)}
                {person.scenes.length} {person.scenes.length === 1 ? 'appearance' : 'appearances'}
                {libraryIcon('right', 13)}
              </span>
            </button>
            <button
              className="sc-filmography"
              type="button"
              aria-label={'Full filmography for ' + person.name}
              onClick={() => openCatalog('performer', person)}
            >
              Full filmography
            </button>
          </li>
        ))}
      </ol>
      {!matches.length && <p className="sc-empty">No performers match these filters.</p>}
    </>
  );
}
