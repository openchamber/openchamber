import { resolve } from "node:path";

import { stopAll } from "./drive.mjs";

await stopAll(resolve(process.argv[2]));
