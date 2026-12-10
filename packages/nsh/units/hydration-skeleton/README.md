# Hydration skeleton evidence

The frozen React states are from `972a38ef824ace0b68e51ddc50b2d03f3bd56991`.
The NSH unit `cb2940605e9a36fa75ac0fbaa89995ddc391bf92` passed seven focused tests.
The strict GTK proof ran against the ready host `892bf429b42ded0d59034fdce19cbac413707eee`.

| States | Themes | Structural match per capture | Strict hints |
|---|---|---:|---:|
| Wide: waiting bright, waiting dim, waiting off | Light, dark | 44/44 controls | 0 in all six |
| Narrow: waiting bright, waiting dim, waiting off | Light, dark | 44/44 controls | 0 in all six |

The accepted capture set is `hydration-skeleton-exact-states`. It includes the
frames, measured native trees, native input hashes, and unmodified strict
comparer output. Earlier captures used incorrect state IDs. The accepted set
has no hints to classify or crops to add to the pairs page.
