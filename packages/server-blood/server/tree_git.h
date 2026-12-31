#pragma once
#include <stddef.h>
#include <stdint.h>

// Worktree commands that run inside the server on libgit2. index_process.c
// sends everything else to its supervised Git child. The engine registers
// itself, so harnesses can still build index_process.c alone.
typedef struct {
    // NULL when this exact command is not native. Nothing has run then.
    void *(*start)(const char *root, const char *args, uint64_t len, const char *input,
                   uint64_t bytes, const char *index, int identity);
    // -2 while running, -1 after a cancelled run, otherwise Git's exit code.
    int (*step)(void *task);
    // Owned by the task until stop.
    const char *(*read)(void *task, int field, size_t *size);
    // Ask the command to end, wait for it and release the task.
    void (*stop)(void *task);
} tree_engine;

extern const tree_engine *tree_git;
