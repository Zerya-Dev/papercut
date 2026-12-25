#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <stdint.h>
#include <string.h>

/* The plain lock of a process is gone as soon as the process closes the file anywhere. This one stays while `file` is open,
   and holds against the plain ones of other processes, too. */
#ifdef F_OFD_SETLK
#define LOCK_COMMAND F_OFD_SETLK
#else
#define LOCK_COMMAND F_SETLK
#endif

/* 0 if `file` is locked now, otherwise the number of the error. */
int32_t papercut_lock_file(int32_t file) {
    struct flock lock;
    memset(&lock, 0, sizeof lock);
    lock.l_type = F_WRLCK;
    lock.l_whence = SEEK_SET;
    return fcntl(file, LOCK_COMMAND, &lock) == 0 ? 0 : errno;
}
