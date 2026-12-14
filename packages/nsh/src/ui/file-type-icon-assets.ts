import type { ImageAsset } from "nsh";

import icon_asciidoc from "./svg/file-types/asciidoc.svg";
import icon_asciidoc_light from "./svg/file-types/asciidoc_light.svg";
import icon_assembly from "./svg/file-types/assembly.svg";
import icon_assembly_light from "./svg/file-types/assembly_light.svg";
import icon_audio from "./svg/file-types/audio.svg";
import icon_audio_light from "./svg/file-types/audio_light.svg";
import icon_babel from "./svg/file-types/babel.svg";
import icon_babel_light from "./svg/file-types/babel_light.svg";
import icon_bibliography from "./svg/file-types/bibliography.svg";
import icon_bibliography_light from "./svg/file-types/bibliography_light.svg";
import icon_bun from "./svg/file-types/bun.svg";
import icon_bun_light from "./svg/file-types/bun_light.svg";
import icon_c from "./svg/file-types/c.svg";
import icon_c_light from "./svg/file-types/c_light.svg";
import icon_clojure from "./svg/file-types/clojure.svg";
import icon_clojure_light from "./svg/file-types/clojure_light.svg";
import icon_cmake from "./svg/file-types/cmake.svg";
import icon_cmake_light from "./svg/file-types/cmake_light.svg";
import icon_console from "./svg/file-types/console.svg";
import icon_console_light from "./svg/file-types/console_light.svg";
import icon_cpp from "./svg/file-types/cpp.svg";
import icon_cpp_light from "./svg/file-types/cpp_light.svg";
import icon_crystal from "./svg/file-types/crystal.svg";
import icon_crystal_light from "./svg/file-types/crystal_light.svg";
import icon_csharp from "./svg/file-types/csharp.svg";
import icon_csharp_light from "./svg/file-types/csharp_light.svg";
import icon_css from "./svg/file-types/css.svg";
import icon_css_light from "./svg/file-types/css_light.svg";
import icon_d from "./svg/file-types/d.svg";
import icon_d_light from "./svg/file-types/d_light.svg";
import icon_dart from "./svg/file-types/dart.svg";
import icon_dart_light from "./svg/file-types/dart_light.svg";
import icon_database from "./svg/file-types/database.svg";
import icon_database_light from "./svg/file-types/database_light.svg";
import icon_diff from "./svg/file-types/diff.svg";
import icon_diff_light from "./svg/file-types/diff_light.svg";
import icon_docker from "./svg/file-types/docker.svg";
import icon_docker_light from "./svg/file-types/docker_light.svg";
import icon_document from "./svg/file-types/document.svg";
import icon_document_light from "./svg/file-types/document_light.svg";
import icon_editorconfig from "./svg/file-types/editorconfig.svg";
import icon_editorconfig_light from "./svg/file-types/editorconfig_light.svg";
import icon_elixir from "./svg/file-types/elixir.svg";
import icon_elixir_light from "./svg/file-types/elixir_light.svg";
import icon_erlang from "./svg/file-types/erlang.svg";
import icon_erlang_light from "./svg/file-types/erlang_light.svg";
import icon_eslint from "./svg/file-types/eslint.svg";
import icon_eslint_light from "./svg/file-types/eslint_light.svg";
import icon_excalidraw from "./svg/file-types/excalidraw.svg";
import icon_excalidraw_light from "./svg/file-types/excalidraw_light.svg";
import icon_favicon from "./svg/file-types/favicon.svg";
import icon_favicon_light from "./svg/file-types/favicon_light.svg";
import icon_fsharp from "./svg/file-types/fsharp.svg";
import icon_fsharp_light from "./svg/file-types/fsharp_light.svg";
import icon_git from "./svg/file-types/git.svg";
import icon_git_light from "./svg/file-types/git_light.svg";
import icon_go from "./svg/file-types/go.svg";
import icon_go_light from "./svg/file-types/go_light.svg";
import icon_graphql from "./svg/file-types/graphql.svg";
import icon_graphql_light from "./svg/file-types/graphql_light.svg";
import icon_groovy from "./svg/file-types/groovy.svg";
import icon_groovy_light from "./svg/file-types/groovy_light.svg";
import icon_handlebars from "./svg/file-types/handlebars.svg";
import icon_handlebars_light from "./svg/file-types/handlebars_light.svg";
import icon_haskell from "./svg/file-types/haskell.svg";
import icon_haskell_light from "./svg/file-types/haskell_light.svg";
import icon_html from "./svg/file-types/html.svg";
import icon_html_light from "./svg/file-types/html_light.svg";
import icon_image from "./svg/file-types/image.svg";
import icon_image_light from "./svg/file-types/image_light.svg";
import icon_java from "./svg/file-types/java.svg";
import icon_java_light from "./svg/file-types/java_light.svg";
import icon_javascript from "./svg/file-types/javascript.svg";
import icon_javascript_light from "./svg/file-types/javascript_light.svg";
import icon_jsconfig from "./svg/file-types/jsconfig.svg";
import icon_jsconfig_light from "./svg/file-types/jsconfig_light.svg";
import icon_json from "./svg/file-types/json.svg";
import icon_json_light from "./svg/file-types/json_light.svg";
import icon_julia from "./svg/file-types/julia.svg";
import icon_julia_light from "./svg/file-types/julia_light.svg";
import icon_kotlin from "./svg/file-types/kotlin.svg";
import icon_kotlin_light from "./svg/file-types/kotlin_light.svg";
import icon_less from "./svg/file-types/less.svg";
import icon_less_light from "./svg/file-types/less_light.svg";
import icon_liquid from "./svg/file-types/liquid.svg";
import icon_liquid_light from "./svg/file-types/liquid_light.svg";
import icon_lisp from "./svg/file-types/lisp.svg";
import icon_lisp_light from "./svg/file-types/lisp_light.svg";
import icon_lock from "./svg/file-types/lock.svg";
import icon_lock_light from "./svg/file-types/lock_light.svg";
import icon_lua from "./svg/file-types/lua.svg";
import icon_lua_light from "./svg/file-types/lua_light.svg";
import icon_makefile from "./svg/file-types/makefile.svg";
import icon_makefile_light from "./svg/file-types/makefile_light.svg";
import icon_markdown from "./svg/file-types/markdown.svg";
import icon_markdown_light from "./svg/file-types/markdown_light.svg";
import icon_mdx from "./svg/file-types/mdx.svg";
import icon_mdx_light from "./svg/file-types/mdx_light.svg";
import icon_nginx from "./svg/file-types/nginx.svg";
import icon_nginx_light from "./svg/file-types/nginx_light.svg";
import icon_nim from "./svg/file-types/nim.svg";
import icon_nim_light from "./svg/file-types/nim_light.svg";
import icon_nix from "./svg/file-types/nix.svg";
import icon_nix_light from "./svg/file-types/nix_light.svg";
import icon_npm from "./svg/file-types/npm.svg";
import icon_npm_light from "./svg/file-types/npm_light.svg";
import icon_objective_c from "./svg/file-types/objective-c.svg";
import icon_objective_c_light from "./svg/file-types/objective-c_light.svg";
import icon_ocaml from "./svg/file-types/ocaml.svg";
import icon_ocaml_light from "./svg/file-types/ocaml_light.svg";
import icon_pdf from "./svg/file-types/pdf.svg";
import icon_pdf_light from "./svg/file-types/pdf_light.svg";
import icon_perl from "./svg/file-types/perl.svg";
import icon_perl_light from "./svg/file-types/perl_light.svg";
import icon_php from "./svg/file-types/php.svg";
import icon_php_light from "./svg/file-types/php_light.svg";
import icon_pnpm from "./svg/file-types/pnpm.svg";
import icon_pnpm_light from "./svg/file-types/pnpm_light.svg";
import icon_powerpoint from "./svg/file-types/powerpoint.svg";
import icon_powerpoint_light from "./svg/file-types/powerpoint_light.svg";
import icon_powershell from "./svg/file-types/powershell.svg";
import icon_powershell_light from "./svg/file-types/powershell_light.svg";
import icon_prettier from "./svg/file-types/prettier.svg";
import icon_prettier_light from "./svg/file-types/prettier_light.svg";
import icon_prisma from "./svg/file-types/prisma.svg";
import icon_prisma_light from "./svg/file-types/prisma_light.svg";
import icon_proto from "./svg/file-types/proto.svg";
import icon_proto_light from "./svg/file-types/proto_light.svg";
import icon_puppet from "./svg/file-types/puppet.svg";
import icon_puppet_light from "./svg/file-types/puppet_light.svg";
import icon_python from "./svg/file-types/python.svg";
import icon_python_light from "./svg/file-types/python_light.svg";
import icon_r from "./svg/file-types/r.svg";
import icon_r_light from "./svg/file-types/r_light.svg";
import icon_react from "./svg/file-types/react.svg";
import icon_react_light from "./svg/file-types/react_light.svg";
import icon_react_ts from "./svg/file-types/react_ts.svg";
import icon_react_ts_light from "./svg/file-types/react_ts_light.svg";
import icon_reason from "./svg/file-types/reason.svg";
import icon_reason_light from "./svg/file-types/reason_light.svg";
import icon_ruby from "./svg/file-types/ruby.svg";
import icon_ruby_light from "./svg/file-types/ruby_light.svg";
import icon_rust from "./svg/file-types/rust.svg";
import icon_rust_light from "./svg/file-types/rust_light.svg";
import icon_sass from "./svg/file-types/sass.svg";
import icon_sass_light from "./svg/file-types/sass_light.svg";
import icon_scala from "./svg/file-types/scala.svg";
import icon_scala_light from "./svg/file-types/scala_light.svg";
import icon_scheme from "./svg/file-types/scheme.svg";
import icon_scheme_light from "./svg/file-types/scheme_light.svg";
import icon_settings from "./svg/file-types/settings.svg";
import icon_settings_light from "./svg/file-types/settings_light.svg";
import icon_shader from "./svg/file-types/shader.svg";
import icon_shader_light from "./svg/file-types/shader_light.svg";
import icon_solidity from "./svg/file-types/solidity.svg";
import icon_solidity_light from "./svg/file-types/solidity_light.svg";
import icon_stylus from "./svg/file-types/stylus.svg";
import icon_stylus_light from "./svg/file-types/stylus_light.svg";
import icon_svg from "./svg/file-types/svg.svg";
import icon_svg_light from "./svg/file-types/svg_light.svg";
import icon_swift from "./svg/file-types/swift.svg";
import icon_swift_light from "./svg/file-types/swift_light.svg";
import icon_terraform from "./svg/file-types/terraform.svg";
import icon_terraform_light from "./svg/file-types/terraform_light.svg";
import icon_tex from "./svg/file-types/tex.svg";
import icon_tex_light from "./svg/file-types/tex_light.svg";
import icon_toml from "./svg/file-types/toml.svg";
import icon_toml_light from "./svg/file-types/toml_light.svg";
import icon_tsconfig from "./svg/file-types/tsconfig.svg";
import icon_tsconfig_light from "./svg/file-types/tsconfig_light.svg";
import icon_twig from "./svg/file-types/twig.svg";
import icon_twig_light from "./svg/file-types/twig_light.svg";
import icon_typescript from "./svg/file-types/typescript.svg";
import icon_typescript_light from "./svg/file-types/typescript_light.svg";
import icon_video from "./svg/file-types/video.svg";
import icon_video_light from "./svg/file-types/video_light.svg";
import icon_vim from "./svg/file-types/vim.svg";
import icon_vim_light from "./svg/file-types/vim_light.svg";
import icon_vlang from "./svg/file-types/vlang.svg";
import icon_vlang_light from "./svg/file-types/vlang_light.svg";
import icon_webassembly from "./svg/file-types/webassembly.svg";
import icon_webassembly_light from "./svg/file-types/webassembly_light.svg";
import icon_word from "./svg/file-types/word.svg";
import icon_word_light from "./svg/file-types/word_light.svg";
import icon_xml from "./svg/file-types/xml.svg";
import icon_xml_light from "./svg/file-types/xml_light.svg";
import icon_yaml from "./svg/file-types/yaml.svg";
import icon_yaml_light from "./svg/file-types/yaml_light.svg";
import icon_yarn from "./svg/file-types/yarn.svg";
import icon_yarn_light from "./svg/file-types/yarn_light.svg";
import icon_zig from "./svg/file-types/zig.svg";
import icon_zig_light from "./svg/file-types/zig_light.svg";
import icon_zip from "./svg/file-types/zip.svg";
import icon_zip_light from "./svg/file-types/zip_light.svg";

export const fileTypeIconAssets: Readonly<Record<string, ImageAsset>> = {
  "asciidoc": icon_asciidoc,
  "asciidoc_light": icon_asciidoc_light,
  "assembly": icon_assembly,
  "assembly_light": icon_assembly_light,
  "audio": icon_audio,
  "audio_light": icon_audio_light,
  "babel": icon_babel,
  "babel_light": icon_babel_light,
  "bibliography": icon_bibliography,
  "bibliography_light": icon_bibliography_light,
  "bun": icon_bun,
  "bun_light": icon_bun_light,
  "c": icon_c,
  "c_light": icon_c_light,
  "clojure": icon_clojure,
  "clojure_light": icon_clojure_light,
  "cmake": icon_cmake,
  "cmake_light": icon_cmake_light,
  "console": icon_console,
  "console_light": icon_console_light,
  "cpp": icon_cpp,
  "cpp_light": icon_cpp_light,
  "crystal": icon_crystal,
  "crystal_light": icon_crystal_light,
  "csharp": icon_csharp,
  "csharp_light": icon_csharp_light,
  "css": icon_css,
  "css_light": icon_css_light,
  "d": icon_d,
  "d_light": icon_d_light,
  "dart": icon_dart,
  "dart_light": icon_dart_light,
  "database": icon_database,
  "database_light": icon_database_light,
  "diff": icon_diff,
  "diff_light": icon_diff_light,
  "docker": icon_docker,
  "docker_light": icon_docker_light,
  "document": icon_document,
  "document_light": icon_document_light,
  "editorconfig": icon_editorconfig,
  "editorconfig_light": icon_editorconfig_light,
  "elixir": icon_elixir,
  "elixir_light": icon_elixir_light,
  "erlang": icon_erlang,
  "erlang_light": icon_erlang_light,
  "eslint": icon_eslint,
  "eslint_light": icon_eslint_light,
  "excalidraw": icon_excalidraw,
  "excalidraw_light": icon_excalidraw_light,
  "favicon": icon_favicon,
  "favicon_light": icon_favicon_light,
  "fsharp": icon_fsharp,
  "fsharp_light": icon_fsharp_light,
  "git": icon_git,
  "git_light": icon_git_light,
  "go": icon_go,
  "go_light": icon_go_light,
  "graphql": icon_graphql,
  "graphql_light": icon_graphql_light,
  "groovy": icon_groovy,
  "groovy_light": icon_groovy_light,
  "handlebars": icon_handlebars,
  "handlebars_light": icon_handlebars_light,
  "haskell": icon_haskell,
  "haskell_light": icon_haskell_light,
  "html": icon_html,
  "html_light": icon_html_light,
  "image": icon_image,
  "image_light": icon_image_light,
  "java": icon_java,
  "java_light": icon_java_light,
  "javascript": icon_javascript,
  "javascript_light": icon_javascript_light,
  "jsconfig": icon_jsconfig,
  "jsconfig_light": icon_jsconfig_light,
  "json": icon_json,
  "json_light": icon_json_light,
  "julia": icon_julia,
  "julia_light": icon_julia_light,
  "kotlin": icon_kotlin,
  "kotlin_light": icon_kotlin_light,
  "less": icon_less,
  "less_light": icon_less_light,
  "liquid": icon_liquid,
  "liquid_light": icon_liquid_light,
  "lisp": icon_lisp,
  "lisp_light": icon_lisp_light,
  "lock": icon_lock,
  "lock_light": icon_lock_light,
  "lua": icon_lua,
  "lua_light": icon_lua_light,
  "makefile": icon_makefile,
  "makefile_light": icon_makefile_light,
  "markdown": icon_markdown,
  "markdown_light": icon_markdown_light,
  "mdx": icon_mdx,
  "mdx_light": icon_mdx_light,
  "nginx": icon_nginx,
  "nginx_light": icon_nginx_light,
  "nim": icon_nim,
  "nim_light": icon_nim_light,
  "nix": icon_nix,
  "nix_light": icon_nix_light,
  "npm": icon_npm,
  "npm_light": icon_npm_light,
  "objective-c": icon_objective_c,
  "objective-c_light": icon_objective_c_light,
  "ocaml": icon_ocaml,
  "ocaml_light": icon_ocaml_light,
  "pdf": icon_pdf,
  "pdf_light": icon_pdf_light,
  "perl": icon_perl,
  "perl_light": icon_perl_light,
  "php": icon_php,
  "php_light": icon_php_light,
  "pnpm": icon_pnpm,
  "pnpm_light": icon_pnpm_light,
  "powerpoint": icon_powerpoint,
  "powerpoint_light": icon_powerpoint_light,
  "powershell": icon_powershell,
  "powershell_light": icon_powershell_light,
  "prettier": icon_prettier,
  "prettier_light": icon_prettier_light,
  "prisma": icon_prisma,
  "prisma_light": icon_prisma_light,
  "proto": icon_proto,
  "proto_light": icon_proto_light,
  "puppet": icon_puppet,
  "puppet_light": icon_puppet_light,
  "python": icon_python,
  "python_light": icon_python_light,
  "r": icon_r,
  "r_light": icon_r_light,
  "react": icon_react,
  "react_light": icon_react_light,
  "react_ts": icon_react_ts,
  "react_ts_light": icon_react_ts_light,
  "reason": icon_reason,
  "reason_light": icon_reason_light,
  "ruby": icon_ruby,
  "ruby_light": icon_ruby_light,
  "rust": icon_rust,
  "rust_light": icon_rust_light,
  "sass": icon_sass,
  "sass_light": icon_sass_light,
  "scala": icon_scala,
  "scala_light": icon_scala_light,
  "scheme": icon_scheme,
  "scheme_light": icon_scheme_light,
  "settings": icon_settings,
  "settings_light": icon_settings_light,
  "shader": icon_shader,
  "shader_light": icon_shader_light,
  "solidity": icon_solidity,
  "solidity_light": icon_solidity_light,
  "stylus": icon_stylus,
  "stylus_light": icon_stylus_light,
  "svg": icon_svg,
  "svg_light": icon_svg_light,
  "swift": icon_swift,
  "swift_light": icon_swift_light,
  "terraform": icon_terraform,
  "terraform_light": icon_terraform_light,
  "tex": icon_tex,
  "tex_light": icon_tex_light,
  "toml": icon_toml,
  "toml_light": icon_toml_light,
  "tsconfig": icon_tsconfig,
  "tsconfig_light": icon_tsconfig_light,
  "twig": icon_twig,
  "twig_light": icon_twig_light,
  "typescript": icon_typescript,
  "typescript_light": icon_typescript_light,
  "video": icon_video,
  "video_light": icon_video_light,
  "vim": icon_vim,
  "vim_light": icon_vim_light,
  "vlang": icon_vlang,
  "vlang_light": icon_vlang_light,
  "webassembly": icon_webassembly,
  "webassembly_light": icon_webassembly_light,
  "word": icon_word,
  "word_light": icon_word_light,
  "xml": icon_xml,
  "xml_light": icon_xml_light,
  "yaml": icon_yaml,
  "yaml_light": icon_yaml_light,
  "yarn": icon_yarn,
  "yarn_light": icon_yarn_light,
  "zig": icon_zig,
  "zig_light": icon_zig_light,
  "zip": icon_zip,
  "zip_light": icon_zip_light,
};
