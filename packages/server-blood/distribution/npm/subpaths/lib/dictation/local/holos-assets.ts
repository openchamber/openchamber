interface HolosAssets {
  [group: string]: Record<string, [url: string, bytes: number, sha256: string]>;
}

export const holosAssets: HolosAssets = {
  "common": {
    "ipa_uk.py": [
      "https://raw.githubusercontent.com/patriotyk/ipa-uk/3faf05ec50fd4880965b6c76f8e479a4f82117f5/ipa_uk/__init__.py",
      15316,
      "81731fc798405a31b8568fa5e1f7a3252bdeaff662debabc96485560487d84ec"
    ],
    "stress.trie": [
      "https://raw.githubusercontent.com/patriotyk/ukrainian-word-stress/d5b37ea0abe9711930d9c3b0b13edec5a0675512/ukrainian_word_stress/data/stress.trie",
      12584944,
      "c84b7add428b9fc1698b3abdac5a13f53361114d687eaa9b5e6116f1ca4fbbec"
    ]
  },
  "mlx": {
    "config.json": [
      "https://huggingface.co/patriotyk/HolosTTS/resolve/5d40fbaa99e55ebd3359a161bc86728ffdbd5c5f/mlx/config.json",
      1942,
      "1f18412d40ce20c97efdfea434f3ee5edd36cf2e3e5d143c4487bc6c692dd278"
    ],
    "model.safetensors": [
      "https://huggingface.co/patriotyk/HolosTTS/resolve/5d40fbaa99e55ebd3359a161bc86728ffdbd5c5f/mlx/model.safetensors",
      537913160,
      "e27f38fdc0aa14d437f2ef0ab22372c0b61fb9bd684eb6cf47ce155236bb273d"
    ],
    "holos.whl": [
      "https://files.pythonhosted.org/packages/20/0c/34507ed5741ee90e0c283f021b4a76bc34ce07f19b1eb333cbbda39f4cf1/holos_tts_mlx-0.1-py3-none-any.whl",
      16650,
      "238c7644cd2fa252d4f3c02570cc6cfed567e973868a3c7f3336ea0042ac5916"
    ]
  },
  "onnx": {
    "decoder.onnx": [
      "https://huggingface.co/patriotyk/HolosTTS/resolve/5d40fbaa99e55ebd3359a161bc86728ffdbd5c5f/onnx/decoder.onnx",
      212379551,
      "8de4592bea18d15398a949a60ea794c3affec31845623179f5245d48e301c800"
    ],
    "encoder.onnx": [
      "https://huggingface.co/patriotyk/HolosTTS/resolve/5d40fbaa99e55ebd3359a161bc86728ffdbd5c5f/onnx/encoder.onnx",
      266448569,
      "948e4ebcc0fac1c8a31f5804d65459275a841cffff78e75d11b4fb14ae183060"
    ],
    "holos_onnx.json": [
      "https://huggingface.co/patriotyk/HolosTTS/resolve/5d40fbaa99e55ebd3359a161bc86728ffdbd5c5f/onnx/holos_onnx.json",
      2566,
      "d83ca98a93515eef8bb85276bf5ae7710f07f6da39b87be3e6fedbfca4476919"
    ],
    "prosody.onnx": [
      "https://huggingface.co/patriotyk/HolosTTS/resolve/5d40fbaa99e55ebd3359a161bc86728ffdbd5c5f/onnx/prosody.onnx",
      68411510,
      "ac5ca06e46b4e4c44670ecb94744e4f5d4214931bfb070b1c63e9f50dbe5e901"
    ],
    "source.onnx": [
      "https://huggingface.co/patriotyk/HolosTTS/resolve/5d40fbaa99e55ebd3359a161bc86728ffdbd5c5f/onnx/source.onnx",
      2467810,
      "ced5242be197382289663f8a0b2760c92593b7c8a4dfedb976e43b0420aeac6b"
    ],
    "holos.whl": [
      "https://files.pythonhosted.org/packages/72/c8/e4f0f4b0f655432b220e324636377c7bdc87c083707eaf5362f6095d286d/holos_tts_onnx-0.4-py3-none-any.whl",
      13247,
      "5aced3caa7f3454c0a0f12ca9ceb9750b695ce502a4360e3913a739b4dc2f621"
    ],
    "dep0.whl": [
      "https://files.pythonhosted.org/packages/ba/7b/5504f91c9c2733f693d7759e50ede5d27119d4da7e5836c46d3b5ff81d56/packaging-26.4-py3-none-any.whl",
      140049,
      "81383611a09c1bc0b08b76e0fd5829d7c6824c65b27a6aee339da133f4233ea2"
    ],
    "dep1.whl": [
      "https://files.pythonhosted.org/packages/5d/b9/9420b2bd42654b864959f81a62da48d3ec5504698a42d929a53167144640/protobuf-7.37.0-py3-none-any.whl",
      181459,
      "34913c332e903b77d163aa93648243d050ad93687dae8fdd4ea88a0a88911e6f"
    ],
    "dep2.whl": [
      "https://files.pythonhosted.org/packages/e6/7f/bcc7654037a71c703a330be75a85a76b0b548c8d0edbfe092a662d268724/flatbuffers-26.12.11-py3-none-any.whl",
      30962,
      "d66fbef33012bcb895eed8254f91ced8c3d5ef4ed6019ae3fe96195edd53e6b3"
    ]
  },
  "darwin-arm64": {
    "python.tar.gz": [
      "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.11.18%2B20261215-aarch64-apple-darwin-install_only_stripped.tar.gz",
      24527281,
      "4532afc17efb9c01267f8ff8e691b5cbd7479e5dfa77c8987043c8d6124af2c8"
    ],
    "numpy.whl": [
      "https://files.pythonhosted.org/packages/0e/0d/f5957185c0ee2f3e12f78715aa9e3b353fd83633316c8532b38faa37e3f6/numpy-2.4.6-cp311-cp311-macosx_11_0_arm64.whl",
      14964111,
      "110f8b71aacb688ec69062bb7f6938a0f8acb01b7c1c4beb453c65b6d234584d"
    ],
    "marisa-trie.whl": [
      "https://files.pythonhosted.org/packages/9e/eb/b17916584f130f93b0f941aa98b72c167145846b5a4d21b0023a1860855d/marisa_trie-1.4.2-cp311-cp311-macosx_11_0_arm64.whl",
      210083,
      "cb56ae80444332cf231b8e6d2d9d9db786dff29fd4455ddbcc31df74fe0b93ad"
    ],
  },
  "darwin-arm64-onnx": {
    "onnxruntime.whl": [
      "https://files.pythonhosted.org/packages/44/be/467b00f09061572f022ffd17e49e49e5a7a789056bad95b54dfd3bee73ff/onnxruntime-1.23.2-cp311-cp311-macosx_13_0_arm64.whl",
      17196113,
      "6f91d2c9b0965e86827a5ba01531d5b669770b01775b23199565d6c1f136616c"
    ]
  },
  "darwin-arm64-mlx": {
    "mlx.whl": [
      "https://files.pythonhosted.org/packages/40/cc/6ece81f054644389c63f9f28a21d4f00afd715abae52f5ab2adf31e23aa4/mlx-0.32.5-cp311-cp311-macosx_14_0_arm64.whl",
      676139,
      "e36d69a23634d9a9be2ca73cee394481768fa79c0616f106bf8304869fb1bc93"
    ],
    "mlx-metal.whl": [
      "https://files.pythonhosted.org/packages/82/9f/de0f97f5f59cef6335c5a22ce9f262da0f1743f70e7ab080286f5fb3bdee/mlx_metal-0.32.5-py3-none-macosx_14_0_arm64.whl",
      45802982,
      "c662c3543b9c5da2cbe121269cdf099d14447a48dac2d4d3e96965df3629c787"
    ]
  },
  "darwin-x64": {
    "python.tar.gz": [
      "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.11.18%2B20261215-x86_64-apple-darwin-install_only_stripped.tar.gz",
      24261819,
      "56b1ed9e7e9a6b70e827026058a0fdba5bbaab843df22d0da376a05a99feea15"
    ],
    "numpy.whl": [
      "https://files.pythonhosted.org/packages/b3/49/ec46835a70be8fa6446c495126ac84fdb28cb2558e1620ffb87a10c8b64c/numpy-2.4.6-cp311-cp311-macosx_10_9_x86_64.whl",
      16969194,
      "0280e0356c0829a18d9de1cb7eee50ec22ca639878d7240307ca0943d73cd2c4"
    ],
    "marisa-trie.whl": [
      "https://files.pythonhosted.org/packages/00/89/9d5a447fbe5b94f2aff0860d7571777c177e3622a6810f2af33f2459eee2/marisa_trie-1.4.2-cp311-cp311-macosx_10_9_x86_64.whl",
      227269,
      "775ecc7a206ef57523a03ab1c161e4538c05b2ce854db440915f74bdd49e5442"
    ],
    "onnxruntime.whl": [
      "https://files.pythonhosted.org/packages/9f/a8/3c23a8f75f93122d2b3410bfb74d06d0f8da4ac663185f91866b03f7da1b/onnxruntime-1.23.2-cp311-cp311-macosx_13_0_x86_64.whl",
      19153857,
      "87d8b6eaf0fbeb6835a60a4265fde7a3b60157cf1b2764773ac47237b4d48612"
    ]
  },
  "linux-x64": {
    "python.tar.gz": [
      "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.11.18%2B20261215-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz",
      28534998,
      "5f30d27b1b62ad31d6a229d8da25a8d331fecde5ee64f8aef0ed53be0dadd0a3"
    ],
    "numpy.whl": [
      "https://files.pythonhosted.org/packages/02/03/74fe2a4cb3817d94d86402f2506554130a2f01414e299b5a843e5a8a957f/numpy-2.4.6-cp311-cp311-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl",
      16918164,
      "89cd468399cfd2504718f0ba50e410dca55a170b61a02ad92bb18c8a65186e93"
    ],
    "marisa-trie.whl": [
      "https://files.pythonhosted.org/packages/ce/39/5eb4eaa48bb8850e624648534c00552fbc1b6932d109504732228b7e8973/marisa_trie-1.4.2-cp311-cp311-manylinux_2_24_x86_64.manylinux_2_28_x86_64.whl",
      1612002,
      "2fab78864e8e3c42982152281e8380ec19902cde681f82e65902c1964115e173"
    ],
    "onnxruntime.whl": [
      "https://files.pythonhosted.org/packages/1d/46/e6f356c9539d2eed44126de3421a81e217da2ad91b22dc11b379cb1e384f/onnxruntime-1.32.0-cp311-cp311-manylinux_2_28_x86_64.whl",
      27773237,
      "5a34fc4dfeb5a7b4a74c95dcba1e773d722abda720b474edf1b0c419dc6d163d"
    ]
  },
  "linux-arm64": {
    "python.tar.gz": [
      "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.11.18%2B20261215-aarch64-unknown-linux-gnu-install_only_stripped.tar.gz",
      28926096,
      "d7724ebe89a9e37ebd1e973f618c691dc434dd588994b41847215689a2e3bba0"
    ],
    "numpy.whl": [
      "https://files.pythonhosted.org/packages/33/a8/6fa8c1a345a8c85dbb21932c447bee07c30a2c2a3f31e369c0a84b300147/numpy-2.4.6-cp311-cp311-manylinux_2_27_aarch64.manylinux_2_28_aarch64.whl",
      15966692,
      "0ab0a9c4ffb1a6d95ef519fe4247dba8eb6b18ad93999f76b7f657039acabd47"
    ],
    "marisa-trie.whl": [
      "https://files.pythonhosted.org/packages/e6/5b/81c7e383763d868f2fbc69a21497683ba8cb659991aca26f5082d66b4809/marisa_trie-1.4.2-cp311-cp311-manylinux_2_24_aarch64.manylinux_2_28_aarch64.whl",
      1594544,
      "90819a46aa8fcb8d8ac867bb0b2e42ffe74c0ca0a5a99fd94bfbff771a933587"
    ],
    "onnxruntime.whl": [
      "https://files.pythonhosted.org/packages/b7/30/103820b32e9dc1d1fcfc5b519fd2de5bd699d25a25895caf5d726350d1b5/onnxruntime-1.32.0-cp311-cp311-manylinux_2_28_aarch64.whl",
      23195070,
      "2303372a85299b6757b0e11e1cbf13e410ddf7e10c37f4b37e99d1c90e7daf7c"
    ]
  },
  "win32-x64": {
    "python.tar.gz": [
      "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.11.18%2B20261215-x86_64-pc-windows-msvc-install_only_stripped.tar.gz",
      25522169,
      "6d08094757f2f7a0dc7bd6f64bdbd4cab2210c4ba203344cd496b1d506c0379e"
    ],
    "numpy.whl": [
      "https://files.pythonhosted.org/packages/c5/31/7fc6239c12bce7e931463251cca4426c465e1876ba3cc785402ef4dd8f4e/numpy-2.4.6-cp311-cp311-win_amd64.whl",
      12608406,
      "1e254a00cdf42b1e4d5b3d68d33af63268d41340d8885df2ab6470f2e1500147"
    ],
    "marisa-trie.whl": [
      "https://files.pythonhosted.org/packages/ec/83/dc3922fa0dbb9f0da54c7e7f3290616feeb3ac2ad17140b7c70c8ee16ec8/marisa_trie-1.4.2-cp311-cp311-win_amd64.whl",
      357582,
      "6e9e063b884f81a195b16238ef549c8e3fe680f661e808c0d34af542c840398e"
    ],
    "onnxruntime.whl": [
      "https://files.pythonhosted.org/packages/07/ff/c797464da311c580ec477077a5c65d7841599a46c35392b5978c0a5ae9a4/onnxruntime-1.32.0-cp311-cp311-win_amd64.whl",
      16695880,
      "d7e0c45cc5f456ad7805e6dd256a7662736cda9c2fd17becae194eb3c2f6df72"
    ]
  },
  "win32-arm64": {
    "python.tar.gz": [
      "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.11.18%2B20261215-aarch64-pc-windows-msvc-install_only_stripped.tar.gz",
      24545836,
      "f4ae5677af32e6f636cfd6d28ec94a1a813c31b2d0761c0c717547a5efd7ad0e"
    ],
    "numpy.whl": [
      "https://files.pythonhosted.org/packages/27/83/140f85a466595a16382996a1bf06b2b54bcd597488921b0c9daaeeda72af/numpy-2.4.6-cp311-cp311-win_arm64.whl",
      10479528,
      "ed9749eef4cbd126da3dc1d6bcb3a57f5eb7ac6a6484146bdbf743f552dfc577"
    ],
    "marisa-trie.whl": [
      "https://files.pythonhosted.org/packages/eb/15/08c7a4245d053be81ce29776fe13d0de0cfa768e4d2399f618093c6274e2/marisa_trie-1.4.2-cp311-cp311-win_arm64.whl",
      514482,
      "3757893e33457cf52ba7b107d420dd469fa66f17eaec59622935fb87a15f2b59"
    ],
    "onnxruntime.whl": [
      "https://files.pythonhosted.org/packages/bd/ff/e14181a5315745007f06612d963c6f739b371452b089b5b8109c2379bd32/onnxruntime-1.32.0-cp311-cp311-win_arm64.whl",
      16027290,
      "23361cdf98afac352d10aa7d9e0a10ceaeb02d38430fb693c6eff370196db62d"
    ]
  }
};
