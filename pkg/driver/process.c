#include <stdint.h>
#include <stdio.h>
#include <unistd.h>
#ifdef __GLIBC__
#include <malloc.h>
#endif

/* Both write only what they find out, in bytes. */

/* Resident, and of these from files. */
void papercut_process(uint64_t *out, size_t length) {
    if (length < 2) return;
    FILE *file = fopen("/proc/self/statm", "re");
    if (!file) return;
    unsigned long long resident = 0, shared = 0;
    long page = sysconf(_SC_PAGESIZE);
    if (page > 0 && fscanf(file, "%*u %llu %llu", &resident, &shared) == 2) {
        out[0] = resident * (uint64_t)page;
        out[1] = shared * (uint64_t)page;
    }
    fclose(file);
}

/* In use on the heap, and freed but kept by malloc. This goes through every freed piece, so it can take long. */
void papercut_heap(uint64_t *out, size_t length) {
    if (length < 2) return;
#if defined(__GLIBC__) && (__GLIBC__ > 2 || __GLIBC_MINOR__ >= 33)
    struct mallinfo2 heap = mallinfo2();
    out[0] = heap.uordblks + heap.hblkhd;
    out[1] = heap.fordblks;
#endif
}

/* glibc gives each thread its own heap, and none of them returns what others could use. Counts for heaps made later. */
void papercut_share_heaps(int32_t count) {
#ifdef __GLIBC__
    mallopt(M_ARENA_MAX, count);
#else
    (void)count;
#endif
}

/* Ends the process at once, also while a thread waits for a disk that does not answer. */
void papercut_leave(int32_t code) { _exit(code); }
