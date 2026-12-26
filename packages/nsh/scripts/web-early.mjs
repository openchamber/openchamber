const FRAME = ["shell", "sidebar"];

export function namesEarlyStart(html, surfaces) {
  const on = FRAME.every((name) => {
    const listed = surfaces.match(new RegExp(`^  ${name}: (true|false),$`, "m"));
    if (!listed) throw new Error(`surfaces.ts no longer lists ${name} as on or off`);
    return listed[1] === "true";
  });
  return on ? html.replace("</head>", () => `<meta name="nsh-early" content="${FRAME.join(",")}" data-on>\n</head>`) : html;
}
