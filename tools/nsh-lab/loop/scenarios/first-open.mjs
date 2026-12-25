// Pages that load their code on the first open: a click opens each, the next one closes it, a third opens it again.
const PAGES = [["Stats", "All time"], ["Archive", "No archived sessions"], ["Scheduled tasks", "No scheduled tasks yet."], ["Issues and PRs", "Open settings"]]
export const scenarios = [{
  name: "pages open the first time and again",
  run: async (side, { note, wait }) => {
    await side.waitText("Issues and PRs", { timeoutMs: 30_000 })
    await wait(6000)
    for (const [page, words] of PAGES) {
      for (const time of ["first open", "closed", "second open"]) {
        await side.click({ text: page })
        await wait(2500)
        note(`${page}, ${time}`, (await side.find({ text: words })).length > 0)
      }
      await side.click({ text: page })
      await wait(1000)
    }
  },
}]
