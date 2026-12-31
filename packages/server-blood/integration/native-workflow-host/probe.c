#include <stdint.h>
#include <stdio.h>

uint64_t ocautomation_run(const char *, uint64_t, char *, uint64_t);

int main(void) {
    static char input[33554433], output[33554432];
    size_t n = fread(input, 1, sizeof input, stdin);
    if (!n || ferror(stdin)) return 65;
    uint64_t written = ocautomation_run(input, n, output, sizeof output);
    if (!written || fwrite(output, 1, written, stdout) != written) return 70;
    return 0;
}
