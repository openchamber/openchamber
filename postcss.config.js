import tailwindcss from "@tailwindcss/postcss"

import descendantVariants from "./scripts/postcss/descendantVariants.mjs"

export default {
  plugins: [tailwindcss(), descendantVariants()],
}
