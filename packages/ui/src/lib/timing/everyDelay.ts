export const everyDelay = (ms: number, run: () => void): (() => void) => {
    const browser = window;
    const timer = browser.setInterval(run, ms);
    return () => browser.clearInterval(timer);
};
