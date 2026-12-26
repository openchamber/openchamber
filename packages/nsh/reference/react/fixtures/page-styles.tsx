import { useState } from "react";
import type { CSSProperties } from "react";

import { Icon } from "@/components/icon/Icon";

import { PAGE_STYLE_MOTION_MS, pageStyleClasses, pageStyleDirections, pageStyleTexts } from "../../../src/ui/page-styles.states";

const id = (name: string) => `page-styles-${name}`;
const { box: BOX, line: LINE, dot: DOT, disabled: DISABLED, dark: DARK, fades: FADES, stillWhenReduced: STILL, faded: FADED, shown: SHOWN, stage: STAGE, chip: CHIP } = pageStyleClasses;
const CUT_START: CSSProperties = { direction: "rtl", unicodeBidi: "plaintext", textAlign: "left" };

function Sides() {
  return <div className="flex flex-col items-start">{pageStyleDirections.map((direction) => (
    <div key={direction} data-testid={id(`sides-${direction}`)} dir={direction} className={`relative ps-6 pe-1 ${BOX}`} style={{ height: 60 }}>
      <div data-testid={id(`padded-${direction}`)} className={DOT} />
      <div data-testid={id(`margin-${direction}`)} className={`${DOT} ms-4 mt-0.5`} />
      <div data-testid={id(`start-${direction}`)} className={`absolute start-1.5 bottom-1 ${DOT}`} />
      <div data-testid={id(`end-${direction}`)} className={`absolute end-1.5 bottom-1 ${DOT}`} />
      <div data-testid={id(`rule-${direction}`)} className="h-3 w-10 border-primary border-s-[5px] rounded-es-[3px]">
        <div data-testid={id(`ruled-${direction}`)} className={DOT} />
      </div>
    </div>
  ))}</div>;
}

function Lines() {
  return (
    <div className="flex flex-col gap-1">
      <div data-testid={id("auto-latin")} dir="auto" className={`${BOX} ${LINE} text-start`}>{pageStyleTexts.latin}</div>
      <div data-testid={id("auto-arabic")} dir="auto" className={`${BOX} ${LINE} text-start`}>{pageStyleTexts.arabic}</div>
      <div data-testid={id("ltr-end")} dir="ltr" className={`${BOX} ${LINE} text-end`}>{pageStyleTexts.latin}</div>
      <div data-testid={id("one-line")} className={`${BOX} ${LINE} truncate`}>{pageStyleTexts.long}</div>
      <div data-testid={id("two-lines")} className={`${BOX} ${LINE} line-clamp-2`}>{pageStyleTexts.long}</div>
      <div data-testid={id("every-line")} className={`${BOX} ${LINE}`}>{pageStyleTexts.long}</div>
      <div data-testid={id("cut-start")} className={`${BOX} ${LINE} truncate`} style={CUT_START}>{pageStyleTexts.path}</div>
    </div>
  );
}

function Numbers() {
  return (
    <div className="flex flex-col gap-1">
      <div data-testid={id("padding")} className="self-start bg-muted py-0.5 pl-[30px] pr-3">
        <div data-testid={id("padding-inner")} className={DOT} />
      </div>
      <div data-testid={id("grid")} className="grid w-[200px] grid-cols-[60px_1fr_1fr] gap-1 bg-muted">
        <div data-testid={id("grid-first")} className="h-3 bg-primary" />
        <div data-testid={id("grid-wide")} className="col-span-2 h-3 bg-primary" />
      </div>
      <div data-testid={id("ratio")} className="aspect-[3] w-[90px] bg-muted" />
      <div className="flex h-3 w-[200px] bg-muted">
        <div data-testid={id("flex-one")} className="flex-1 bg-primary" />
        <div data-testid={id("flex-three")} className="grow-3 basis-0 bg-secondary" />
      </div>
    </div>
  );
}

function States() {
  return (
    <div className="flex gap-2">
      <button type="button" data-testid={id("disabled")} disabled className={DISABLED} />
      <button type="button" data-testid={id("aria-disabled")} aria-disabled className={DISABLED} />
      <div data-testid={id("dark")} className={DARK} />
      <Icon data-testid={id("tint")} name="loader-4" className="size-6 text-[#ff0000]" />
      <div data-testid={id("tint-bar")} className="size-6" style={{ background: "#ff0000", mask: `url(${pageStyleTexts.bar}) center / contain no-repeat` }} />
      <div data-testid={id("shadow")} className="size-6 bg-background shadow-[0_2px_6px_rgba(0,0,0,0.5)]" />
      <div data-testid={id("gradient")} className="size-6 bg-[linear-gradient(to_right,#ff0000,#0000ff)]" />
      <div data-testid={id("blur")} className="size-6 bg-primary blur-[2px]" />
      <div data-testid={id("corner")} className="size-6 rounded-[8px] bg-primary [corner-shape:squircle]" />
    </div>
  );
}

function Paint() {
  return (
    <div className="flex gap-2">
      <div data-testid={id("mask")} className="size-6 bg-primary" style={{ maskImage: "linear-gradient(to right, #000, transparent)" }} />
      <div data-testid={id("faint")} className="size-6 bg-primary opacity-40" />
      <div data-testid={id("round")} className="size-6 rounded-[10px] rounded-tl-none bg-primary" />
      <div data-testid={id("lines")} className="size-6 border border-b-4 border-dashed border-primary" />
      <div data-testid={id("left-line")} className="size-6" style={{ borderLeft: "3px solid #ff0000", backgroundColor: "#00ff00" }} />
      <div data-testid={id("blend")} className="size-6" style={{ backgroundColor: "#808080", mixBlendMode: "screen" }} />
      <div data-testid={id("type")} className="text-[13px] font-semibold italic tabular-nums underline" style={{ lineHeight: "24px", letterSpacing: 1 }}>{pageStyleTexts.latin}</div>
    </div>
  );
}

function Inline() {
  return (
    <div className="flex flex-col gap-1">
      <div data-testid={id("sentence")} className={`${BOX} ${LINE}`}>
        {pageStyleTexts.latin} <span data-testid={id("chip")} className={`inline-flex align-middle ${CHIP}`} style={{ marginBlock: -2 }} /> {pageStyleTexts.latin}
      </div>
      <div data-testid={id("listed")} className="h-3 w-6 bg-muted" />
      <img data-testid={id("fitted")} alt="" src={pageStyleTexts.bar} className="h-3 w-10 cursor-pointer object-contain" />
    </div>
  );
}

function Easings() {
  return (
    <div className={`flex flex-col ${STAGE}`}>
      <div className="flex gap-1">
        {["ease", "curve", "shift"].map((name) => <button key={name} type="button" data-testid={id(name)} className="size-6 bg-muted" />)}
      </div>
      <div data-testid={id("eased")} className="h-3 w-10 bg-primary" />
      <div data-testid={id("shifted")} className={DOT} />
      <div data-testid={id("curved")} className="h-3 w-10 bg-primary" />
    </div>
  );
}

function Places() {
  return (
    <div className="flex h-10 gap-4 pt-3 ps-3">
      <div data-testid={id("transform")} className={DOT} style={{ transform: "translateX(4px) rotate(90deg) scale(1.5)" }} />
      <div data-testid={id("translate")} className={`${DOT} translate-y-[5px]`} />
      <div data-testid={id("rotate")} className={`${DOT} rotate-45`} />
      <div data-testid={id("scale")} className={`${DOT} scale-50`} />
      <div data-testid={id("hidden")} className={`${DOT} invisible`} />
      <div className="relative size-6">
        <div data-testid={id("under")} className="absolute inset-0 bg-muted" />
        <div data-testid={id("through")} className="pointer-events-none absolute inset-y-0 start-0 w-6">
          <div data-testid={id("touched")} className={`pointer-events-auto ${DOT}`} />
        </div>
      </div>
      <div className="relative size-6">
        <div data-testid={id("shown-page")} className="absolute inset-0 bg-muted" />
        <div data-testid={id("hidden-page")} className="pointer-events-none absolute inset-0" />
      </div>
    </div>
  );
}

const SPRING_MS = 461.65;
const fitted = (progress: number) => progress >= 1 ? 1 : 1 - (1 + 9.233 * progress) * Math.exp(-9.233 * progress);
const SPRING = `linear(${Array.from({ length: 49 }, (_, i) => fitted(i / 48).toFixed(3)).join(",")})`;

function Motion() {
  const [moved, setMoved] = useState(false);
  const glides = (property: string, timing: string, ms = PAGE_STYLE_MOTION_MS): CSSProperties => ({ transition: `${property} ${ms}ms ${timing}` });
  const faded = moved ? FADED : SHOWN;
  return (
    <div data-testid={id("motion")} className={`flex flex-col ${STAGE}`}>
      <button type="button" data-testid={id("move")} className={`${BOX} h-6`} onClick={() => setMoved(!moved)} />
      <div className="flex">
        <div data-testid={id("glide")} className="h-3 bg-primary motion-reduce:transition-none!" style={{ width: moved ? 160 : 40, ...glides("width", SPRING) }} />
        <div data-testid={id("pushed")} className={DOT} />
      </div>
      <div data-testid={id("growth")} className="w-10 bg-primary motion-reduce:transition-none!" style={{ height: moved ? 40 : 12, ...glides("height", SPRING) }} />
      <div data-testid={id("transition")} className={`${FADES} ${faded}`} />
      <div data-testid={id("spring")} className={DOT} style={{ transform: `translateX(${moved ? 60 : 0}px)`, ...glides("transform", SPRING, SPRING_MS) }} />
      <div data-testid={id("animated")} className={DOT} style={{ transform: `translateX(${moved ? 60 : 0}px)`, ...glides("transform", "ease-out") }} />
      <div data-testid={id("animated-fade")} className={DOT} style={{ opacity: moved ? 0.25 : 1, ...glides("opacity", "linear") }} />
      <div data-testid={id("reduced")} className={`${FADES} ${STILL} ${faded}`} />
    </div>
  );
}

export function PageStylesFixture() {
  return (
    <div data-testid="fixture" className="flex flex-col items-start gap-4 self-start bg-background p-4 text-foreground">
      <Sides />
      <Lines />
      <Numbers />
      <States />
      <Paint />
      <Places />
      <Motion />
      <Inline />
      <Easings />
    </div>
  );
}
