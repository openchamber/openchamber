// What the terminal draws besides plain letters: faint text beside full, frames and blocks whose rows have to join. Compare the pictures: React paints a canvas, so only its text has facts.
export const scenarios = ["dark", "light"].map((theme) => ({
  name: `faint text, frames and blocks, ${theme}`, theme, width: 1290, height: 841,
  query: ({ sessions }) => `?session=${sessions.main}`,
  run: async (side, { note, wait, shot }) => {
    await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(6000)
    const at = (await side.find({ labelPrefix: "Terminal" })).find(({ x, w }) => x >= 1290 - 54 && w > 0)
    await side.click({ x: at.cx, y: at.cy }); await wait(2500)
    const print = async (text) => { await side.type(text); await side.press("Enter"); await wait(1200) }
    await print("PS1='$ '; clear")
    await print(String.raw`printf 'full \e[2mfaint\e[0m \e[31mred \e[2mfaint\e[0m \e[32mgreen \e[2mfaint\e[0m \e[7;2minverse\e[0m\n┌──┬──┐ ╔══╦══╗ ╭──╮\n│ab│cd│ ║ab║cd║ │ok│\n├──┼──┤ ╠══╬══╣ ╰──╯\n\e[2m└──┴──┘\e[0m ╚══╩══╝ ┅┅┅┅\n\e[32m████▓▓▒▒░░ ▁▂▃▄▅▆▇█ ▌▐▖▗▘▝\e[0m\n\e[34m████\e[2m████\e[0m ┏━┓╱╲╳\n     ┗━┛\n'`)
    await wait(1500); await shot("drawn"); note("reached the end", true)
  },
}))
