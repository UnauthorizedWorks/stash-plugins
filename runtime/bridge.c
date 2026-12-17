// Stash raw plugin relay. No JSON parsing, network listener or request replay.
#define _DEFAULT_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>

static void fail(const char *message) {
    fprintf(stderr, "%s\n", message);
    printf("{\"output\":{\"error\":\"%s\"}}\n", message);
    exit(1);
}

static int dial(void) {
    struct sockaddr_un a = {.sun_family = AF_UNIX, .sun_path = ".ipc/worker.sock"};
    int fd = socket(AF_UNIX, SOCK_STREAM, 0);
    if (fd < 0) fail("Cannot open local socket");
    if (connect(fd, (struct sockaddr *)&a, sizeof a) == 0) return fd;
    int err = errno;
    close(fd);
    if (err != ENOENT && err != ECONNREFUSED && err != EINTR)
        fail("Cannot connect to plugin socket");
    return -1;
}

static pid_t launch(int gate) {
    char owner[32];
    snprintf(owner, sizeof owner, "%ld", (long)getppid());
    pid_t pid = fork();
    if (pid < 0) fail("Cannot launch worker");
    if (pid == 0) {
        close(gate);
        if (setsid() < 0) _exit(1);
        // Never hold open Stash's stdin/stdout/stderr after the relay exits.
        int nullfd = open("/dev/null", O_RDWR);
        if (nullfd < 0) _exit(1);
        for (int i = 0; i < 3; i++)
            if (dup2(nullfd, i) < 0) _exit(1);
        if (nullfd > 2) close(nullfd);
        execlp("python3", "python3", "-I", "-B", "backend/worker.py", owner, (char *)NULL);
        _exit(127);
    }
    return pid;
}

static int ready(void) {
    // Only serialize startup and the one-byte handshake. Long tasks may overlap.
    int gate = open(".ipc/start.lock", O_RDWR | O_CREAT | O_NOFOLLOW, 0600);
    if (gate < 0 || flock(gate, LOCK_EX) != 0) fail("Cannot lock plugin runtime");
    pid_t child = 0;
    for (int i = 0; i < 500; i++) {
        int fd = dial();
        if (fd >= 0) {
            struct timeval timeout = {.tv_sec = 10};
            setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof timeout);
            char ack;
            ssize_t n = read(fd, &ack, 1);
            if (n == 1 && ack == 'R') {
                timeout.tv_sec = 0;
                setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof timeout);
                close(gate);
                return fd;
            }
            close(fd);
            if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK))
                fail("Plugin worker did not respond");
        } else if (!child) {
            child = launch(gate);
        } else {
            int status;
            if (waitpid(child, &status, WNOHANG) == child)
                fail("Plugin worker failed to start. Check Python 3.10+ on PATH and plugin files.");
        }
        usleep(20000);
    }
    fail("Timed out starting plugin worker");
    return -1;
}

static int relay(int from, int to) {
    char buffer[32768];
    int any = 0;
    for (;;) {
        ssize_t n = read(from, buffer, sizeof buffer);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) return n == 0 && any;
        for (ssize_t off = 0; off < n;) {
            ssize_t written = write(to, buffer + off, (size_t)(n - off));
            if (written < 0 && errno == EINTR) continue;
            if (written <= 0) return 0;
            off += written;
        }
        any = 1;
    }
}

int main(int argc, char **argv) {
    if (argc != 2 || chdir(argv[1]) != 0) fail("Cannot open plugin directory");
    if (access(PLUGIN_ID ".yml", R_OK) != 0) fail("Wrong directory for " PLUGIN_ID);
    umask(0077);
    struct stat s;
    if ((mkdir(".ipc", 0700) && errno != EEXIST) ||
        lstat(".ipc", &s) || !S_ISDIR(s.st_mode) ||
        s.st_uid != geteuid() || (s.st_mode & 0077))
        fail("Plugin .ipc must be a private directory owned by Stash");
    signal(SIGPIPE, SIG_IGN);
    int fd = ready();
    if (!relay(STDIN_FILENO, fd) || shutdown(fd, SHUT_WR) != 0)
        fail("Request interrupted. Reload to check the saved state.");
    int ok = relay(fd, STDOUT_FILENO);
    close(fd);
    return ok ? 0 : 1;
}
