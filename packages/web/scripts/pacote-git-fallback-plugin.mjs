// external: #7966 OpenCode's patches/pacote@21.5.1.patch does not reach npm installs of @opencode/core
const PACOTE_GIT_FALLBACK = 'if (er.constructor.name.match(/^Http/)) {';

export const pacoteGitFallbackPlugin = (rewritten) => ({
  name: 'opencode-pacote-git-fallback',
  setup(build) {
    build.onLoad({ filter: /[/\\]pacote[/\\]lib[/\\]git\.js$/ }, async (args) => {
      const code = await Bun.file(args.path).text();
      if (!code.includes(PACOTE_GIT_FALLBACK)) return undefined;
      rewritten.add(args.path);
      return {
        loader: 'js',
        contents: code.replace(
          PACOTE_GIT_FALLBACK,
          "if ((typeof er.statusCode === 'number' && er.statusCode >= 400) || /^TAR_/.test(er.code)) {",
        ),
      };
    });
  },
});
