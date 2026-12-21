// Cut the eyes out of the silhouette so the row shows through at 12px.
const path = (d) => `<path fill="currentColor" fill-rule="evenodd" d="${d}"/>`
const dot = (x, y, r) => `<circle fill="currentColor" cx="${x}" cy="${y}" r="${r}"/>`
const eyes = (y) => `M7 ${y}a1.5 1.5 0 0 1 3 0v2a1.5 1.5 0 0 1-3 0ZM14 ${y}a1.5 1.5 0 0 1 3 0v2a1.5 1.5 0 0 1-3 0Z`
const face = (top) => path(`M8 ${top}h8a5 5 0 0 1 5 5V17a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V${top + 5}a5 5 0 0 1 5-5Z` + eyes(9.5 + top / 2))
const underHat = face(11)

// The suffix of each name is stored in avatar.icon.
export const leadBotGlyphs = new Map([
  ["lead-bot-antenna", face(8) + dot(12, 3.5, 2.5) + path("M11 5h2v4h-2zM0 12h2v6H0zM22 12h2v6h-2z")],
  ["lead-bot-wizard", underHat + path("M1 10Q4 8 6 8L10 2Q11 0 14 1L20 4L14 4.5L18 8L23 10Z")],
  ["lead-bot-crown", face(9) + path("M4 8L3 2L8.5 5L12 0L15.5 5L21 2L20 8Z")],
  ["lead-bot-halo", face(9) + path("M3 4a9 3.5 0 1 0 18 0a9 3.5 0 1 0-18 0M7 4a5 1.2 0 1 0 10 0a5 1.2 0 1 0-10 0")],
  ["lead-bot-flag", face(9) + path("M8 10V1H20L17 4L20 7H10V10Z")],
  ["lead-bot-bowler", underHat + path("M1 8H5C5-1 19-1 19 8H23V10H1Z")],
  ["lead-bot-horns", path("M2 2Q5 7 10 7H14Q19 7 22 2Q23 8 21 11V16Q21 22 12 22Q3 22 3 16V11Q1 8 2 2ZM6 11L11 13V16Q6 16 6 11ZM18 11L13 13V16Q18 16 18 11Z")],
  ["lead-bot-cat", path("M2 4Q2 1 4 3L9 7Q12 6 15 7L20 3Q22 1 22 4V14Q22 22 12 22Q2 22 2 14Z" + eyes(12.5) + "M10 17H14L12 19Z")],
  ["lead-bot-headphones", path("M0 13C0-2 24-2 24 13V19H21V12C21 1 3 1 3 12V19H0Z M10 8H14Q19 8 19 13V17Q19 22 14 22H10Q5 22 5 17V13Q5 8 10 8Z M8 13.25a1.25 1.25 0 0 1 2.5 0v2.5a1.25 1.25 0 0 1-2.5 0ZM13.5 13.25a1.25 1.25 0 0 1 2.5 0v2.5a1.25 1.25 0 0 1-2.5 0Z")],
  ["lead-bot-sprout", face(9) + path("M12 10Q4 10 3 3Q11 3 12 8Q12 1 21 1Q20 9 12 10Z")],
  ["lead-bot-visor", path("M3 10Q3 3 10 3H14Q21 3 21 10H23V16H20L16 21H8L4 16H1V10ZM5 10L7 15H17L19 10L12 11Z")],
  ["lead-bot-cyclops", dot(12, 3, 2.5) + path("M11 4H13V8H11Z") + path("M7 7H17Q22 7 22 12V17Q22 22 17 22H7Q2 22 2 17V12Q2 7 7 7ZM7 14.5a5 5 0 1 0 10 0a5 5 0 1 0-10 0") + dot(13, 14, 2.25)],
  ["lead-bot-heart", face(10) + path("M12 9L7 5C3 1 10-2 12 2C14-2 21 1 17 5Z")],
  ["lead-bot-bolt", face(10) + path("M15 0L6 6H11L9 10L19 4H14Z")],
  ["lead-bot-antlers", face(9) + path("M1 2H3V5L6 6V1H8V7L11 10H7L5 8Q0 8 1 2M23 2H21V5L18 6V1H16V7L13 10H17L19 8Q24 8 23 2")],
  ["lead-bot-tophat", underHat + path("M2 8H6L5 1H19L18 8H22V10H2Z")],
  ["lead-bot-bear", dot(5, 7, 4) + dot(19, 7, 4) + path("M10 6H14a7 7 0 0 1 7 7v2a7 7 0 0 1-7 7H10a7 7 0 0 1-7-7v-2a7 7 0 0 1 7-7Z" + eyes(11.5) + "M11.25 16h1.5a1.25 1.25 0 0 1 0 2.5h-1.5a1.25 1.25 0 0 1 0-2.5Z")],
  ["lead-bot-bunny", face(9) + path("M6 11C-2-1 9-5 10 10ZM14 10C15-5 26-1 18 11Z")],
  ["lead-bot-chef", underHat + dot(6, 6, 4) + dot(18, 6, 4) + dot(12, 5, 5) + path("M5 6H19V10H5Z")],
  ["lead-bot-graduate", underHat + path("M0 5L12 0L24 5L12 10Z") + path("M1 5H3V14H1Z")],
  ["lead-bot-cowboy", underHat + path("M0 5Q2 8 5 7L7 1Q12 4 17 1L19 7Q22 8 24 5Q23 10 18 10H6Q1 10 0 5Z")],
  ["lead-bot-signal", underHat + path("M2 5Q12-4 22 5L20 7Q12 0 4 7ZM6 9Q12 3 18 9L16 11Q12 7 8 11Z")],
  ["lead-bot-shades", path("M8 4H16a6 6 0 0 1 6 6v5a6 6 0 0 1-6 6H8a6 6 0 0 1-6-6v-5a6 6 0 0 1 6-6ZM4 9H20L19 14Q14 17 12 11Q10 17 5 14Z")],
  ["lead-bot-glasses", path("M8 4H16a6 6 0 0 1 6 6v5a6 6 0 0 1-6 6H8a6 6 0 0 1-6-6v-5a6 6 0 0 1 6-6ZM4 12.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M13 12.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0") + dot(7.5, 12.5, 1.5) + dot(16.5, 12.5, 1.5)],
])
