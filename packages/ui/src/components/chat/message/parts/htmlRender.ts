import { z } from 'zod';

import type { FrameScrollDirection } from '@/components/chat/lib/scroll/timelineScrollIntent';
import { PREVIEW_BRIDGE_CHANNEL } from '@/lib/browser/previewFrameHost';
import { SANDBOX_STORAGE_SCRIPT } from '@/lib/browser/sandboxStorage';
import type { ChatQuoteAnchor } from '@/lib/chatQuoteAnchor';
import type { JsonValue } from '@/lib/opencode/model';
import { chartSeriesColors, KIT_SHARED_CSS, kitVariables } from '@/components/chat/lib/visualKit';
import { MAX_PAGE_SUMMARY_LENGTH, pageAnswerSummary } from '@/components/chat/uiBlocks/answer';
import { createQuoteCapsulePlacer } from '@/components/chat/message/quoteCapsulePlacer';
import { onColor } from '@/lib/theme/color';
import { getReadableThemeColors } from '@/lib/theme/readableColors';
import { opaqueSurface } from '@/lib/theme/transparency';
import type { Theme } from '@/types/theme';


export const HTML_RENDER_MIN_HEIGHT = 48;
const HTML_RENDER_MAX_HEIGHT = 20_000;
// Full screen shows a try for a taller frame, so from this height up it tries
// only a scroller spanning the frame. See "A page sized to its frame" in DOCUMENTATION.md.
const HTML_RENDER_CONTAINED_TRY_BELOW = 200;
const CONTAINED_MARK_ID = 'oc-html-render-contained';
// A page that replaces its boxes on every resize makes each one look untried.
const HTML_RENDER_MAX_FAILED_TRIES = 3;
// Content that arrives during a try hides whether the box follows the frame, so
// the height holds until the page has been unchanged this long.
const HTML_RENDER_QUIET_MS = 150;

const MESSAGE_PREFIX = 'openchamber:html-render:';
const THEME_MESSAGE = `${MESSAGE_PREFIX}theme`;
const SIZE_MESSAGE = `${MESSAGE_PREFIX}size`;
const TRY_SIZE_MESSAGE = `${MESSAGE_PREFIX}try-size`;
const REPORT_SIZE_MESSAGE = `${MESSAGE_PREFIX}report-size`;
const OPEN_LINK_MESSAGE = `${MESSAGE_PREFIX}open-link`;
const OPEN_IMAGE_MESSAGE = `${MESSAGE_PREFIX}open-image`;
const ANSWER_STATE_MESSAGE = `${MESSAGE_PREFIX}answer-state`;
const DECLINE_MESSAGE = `${MESSAGE_PREFIX}decline`;
const DECLINE_PLACED_MESSAGE = `${MESSAGE_PREFIX}decline-placed`;
const SELECTION_MESSAGE = `${MESSAGE_PREFIX}selection`;
const SELECTION_ESCAPE_MESSAGE = `${MESSAGE_PREFIX}selection-escape`;
const MARK_CLICK_MESSAGE = `${MESSAGE_PREFIX}mark-click`;
const SCROLL_MESSAGE = `${MESSAGE_PREFIX}scroll`;
const CLEAR_SELECTION_MESSAGE = `${MESSAGE_PREFIX}clear-selection`;
const MARKS_MESSAGE = `${MESSAGE_PREFIX}marks`;
const REVEAL_MESSAGE = `${MESSAGE_PREFIX}reveal`;
const POINTER_MESSAGE = `${MESSAGE_PREFIX}pointer`;
const SCRIPT_ERROR_MESSAGE = `${MESSAGE_PREFIX}script-error`;
const HTML_RENDER_SELECTION_MAX_LENGTH = 20_000;
const SCRIPT_ERROR_MAX_COUNT = 5;
const SCRIPT_ERROR_MAX_LENGTH = 500;
const SCRIPT_ERROR_SETTLE_MS = 400;
const IMAGE_MAX_COUNT = 100;
const IMAGE_TITLE_MAX_LENGTH = 200;
const IMAGE_DATA_URL_MAX_LENGTH = 36 * 1024 * 1024;
const IMAGE_GALLERY_MAX_TOTAL_LENGTH = 48 * 1024 * 1024;
const IMAGE_INTERACTIVE_SELECTOR = 'a[href],button,[role="button"],[role="link"],[role="option"],[role="radio"],[role="checkbox"],[role="tab"],[role="menuitem"],[role="switch"],[tabindex]:not([tabindex="-1"]),[onclick],label,summary,.oc-option,.oc-button';
const SAFE_RENDER_IMAGE_SRC = /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[A-Za-z0-9+/=\s]+$/i;
const ANSWER_CONTROLS = 'button:not([data-oc-decline],[data-oc-quote-capsule]),input:not([type=hidden]),select,textarea,a[href],label,summary,.oc-option,.oc-button,[onclick],[role=button],[tabindex]:not([tabindex="-1"]),[contenteditable]:not([contenteditable=false])';
const HTML_RENDER_FLASH_DURATION_MS = 1600;

export interface HtmlRenderTheme {
    appearance: 'light' | 'dark';
    variables: Record<string, string>;
}

export interface HtmlRenderMetrics {
    rem: number;
    text: number;
    sans: string;
    mono: string;
}

export function htmlRenderTheme(theme: Theme, metrics: HtmlRenderMetrics): HtmlRenderTheme {
    const { surface, interactive, primary, status, syntax } = theme.colors;
    const dark = theme.metadata.variant === 'dark';
    const readable = getReadableThemeColors(theme);
    const dangerInk = onColor(status.error, surface.background);
    return {
        appearance: theme.metadata.variant,
        variables: {
            '--background': surface.background,
            '--foreground': surface.foreground,
            '--muted': surface.muted,
            '--muted-foreground': surface.mutedForeground,
            '--card': surface.elevated,
            '--card-foreground': surface.elevatedForeground,
            '--border': interactive.border,
            '--primary': primary.base,
            '--primary-foreground': primary.foreground ?? surface.background,
            '--destructive': status.error,
            '--warning': status.warning,
            '--success': status.success,
            '--info': status.info,
            '--code-background': syntax.base.background,
            '--code-foreground': syntax.base.foreground,
            ...Object.fromEntries(chartSeriesColors(theme).map((color, index) => [`--chart-${index + 1}`, color])),
            ...kitVariables(theme),
            ...Object.fromEntries(chartSeriesColors(theme).map((_, index) => [`--oc-series-${index + 1}`, `var(--chart-${index + 1})`])),
            '--oc-tone-success': 'var(--success)',
            '--oc-tone-warning': 'var(--warning)',
            '--oc-tone-error': 'var(--destructive)',
            '--oc-tone-info': 'var(--info)',
            '--oc-ink': opaqueSurface(surface.background),
            '--oc-destructive-text': readable.tinted.error,
            '--oc-destructive-ink': dangerInk,
            '--oc-destructive-away': dangerInk === '#000000' ? '#ffffff' : '#000000',
            '--oc-selection': interactive.selection,
            '--oc-selection-foreground': readable.selectionForeground,
            '--oc-field-bg': dark ? `color-mix(in srgb,${surface.background} 50%,${surface.elevated})` : surface.elevated,
            '--oc-raised-bg': dark ? `color-mix(in srgb,${surface.foreground} 9%,${surface.elevated})` : surface.background,
            '--oc-corners': String(theme.corners ?? 1),
            '--oc-rem': `${metrics.rem}px`,
            '--oc-text': `${metrics.text}px`,
            '--radius': `${metrics.rem * 0.5625 * (theme.corners ?? 1)}px`,
            '--font-sans': metrics.sans,
            '--font-mono': metrics.mono,
            '--oc-quote-mark': primary.base,
        },
    };
}

const rem = (amount: number) => `calc(var(--oc-rem) * ${amount})`;
const radius = (amount: number) => `calc(var(--oc-rem) * ${amount} * var(--oc-corners))`;
const wash = (amount: number) => `color-mix(in srgb,var(--foreground) ${amount}%,transparent)`;
const FOCUS_LINE = `outline:1.5px solid ${wash(60)}`;

const redContrast = (when: string) => {
    const on = `clamp(0,(${when}) * 99999,1)`;
    return `color(from var(--destructive) xyz-d65 calc(${on} * .9505) ${on} calc(${on} * 1.089))`;
};

const OPTION_CSS = '.oc-options{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr))}'
    + '.oc-option{display:flex;flex-direction:column;justify-content:flex-start;align-items:flex-start;gap:4px;box-sizing:border-box;width:100%;padding:16px;border:0;border-radius:var(--radius);background-color:color-mix(in srgb,var(--foreground) var(--oc-tile-tone),transparent);color:var(--foreground);font:inherit;text-align:start;cursor:pointer;transition:background-color .15s,color .15s}'
    + '.oc-option:hover{background-color:color-mix(in srgb,var(--foreground) var(--oc-tile-hover-tone),transparent)}'
    + '.oc-option[aria-pressed=true]{background-color:var(--oc-selection);color:var(--oc-selection-foreground)}'
    + '.oc-option:disabled{cursor:default}.oc-option:disabled:not([aria-pressed=true]){opacity:.5;pointer-events:none}'
    + `.oc-button{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:${rem(0.5)};box-sizing:border-box;height:${rem(2)};padding:0 ${rem(0.75)};border:0;border-radius:${radius(0.4375)};background-color:var(--foreground);color:var(--oc-ink);font:inherit;font-size:${rem(0.84375)};line-height:1.45;font-weight:500;white-space:nowrap;cursor:pointer;transition:background-color .15s,color .15s,opacity .15s}`
    + '.oc-button:hover{background-color:color-mix(in srgb,var(--foreground) 90%,var(--oc-ink))}.oc-button:active{background-color:color-mix(in srgb,var(--foreground) 83%,var(--oc-ink))}'
    + '.oc-button:disabled{opacity:.5;cursor:default;pointer-events:none}'
    + `.oc-button:is([data-variant=outline],[data-oc-decline]){background-color:${wash(7)};color:var(--foreground)}`
    + `.oc-button:is([data-variant=outline],[data-oc-decline]):hover{background-color:${wash(11)}}.oc-button:is([data-variant=outline],[data-oc-decline]):active{background-color:${wash(15)}}`
    + `.oc-button[data-variant=outline]{box-shadow:inset 0 .5px 0 0 ${wash(8)}}`
    + '.oc-button[data-variant=destructive]{background-color:transparent;color:var(--oc-destructive-text)}'
    + '.oc-button[data-variant=destructive]:hover{background-color:transparent;color:color-mix(in srgb,var(--oc-destructive-text) 78%,var(--foreground))}.oc-button[data-variant=destructive]:active{background-color:transparent;color:color-mix(in srgb,var(--oc-destructive-text) 65%,var(--foreground))}'
    + '.oc-button[data-variant=destructive-confirm]{background-color:var(--destructive);color:var(--oc-destructive-ink)}'
    + '.oc-button[data-variant=destructive-confirm]:hover{background-color:color-mix(in srgb,var(--destructive) 90%,var(--oc-destructive-away))}.oc-button[data-variant=destructive-confirm]:active{background-color:color-mix(in srgb,var(--destructive) 80%,var(--oc-destructive-away))}'
    + `@supports (color:color(from red xyz-d65 calc(x * 1) y z)){.oc-button[data-variant=destructive-confirm]{--oc-destructive-ink:${redContrast('0.179 - y')};--oc-destructive-away:${redContrast('y - 0.179')}}}`
    + `.oc-button[data-oc-decline]{margin-inline-start:${rem(0.5)}}`
    + '.oc-button[data-oc-sending]{-webkit-text-fill-color:transparent}.oc-button[data-oc-sending]>*{visibility:hidden}'
    + '.oc-button[data-oc-sending]::after{content:"";position:absolute;inset:0;margin:auto;box-sizing:border-box;width:.875rem;height:.875rem;border:1.5px solid currentColor;border-inline-end-color:transparent;border-radius:50%;animation:oc-sending .8s linear infinite}'
    + '@keyframes oc-sending{to{transform:rotate(1turn)}}'
    + `.oc-option:focus-visible{${FOCUS_LINE};outline-offset:-1.5px}.oc-option[aria-pressed=true]:focus-visible{outline-color:color-mix(in srgb,currentColor 60%,transparent)}`
    + `.oc-button:focus-visible{${FOCUS_LINE};outline-offset:1.5px}`;

const CHEVRON = 'linear-gradient(45deg,transparent 50%,var(--muted-foreground) 50%),linear-gradient(135deg,var(--muted-foreground) 50%,transparent 50%)';
const KIT_CSS = KIT_SHARED_CSS
    + '.oc-muted{color:var(--muted-foreground)}'
    + '.oc-num{font-variant-numeric:tabular-nums;text-align:end}'
    + `.oc-table{overflow-x:auto;overscroll-behavior-x:none;border:1px solid color-mix(in srgb,var(--border) 70%,transparent);border-radius:${radius(0.5625)};background-color:var(--card)}`
    + '.oc-table table{width:100%;border-collapse:collapse}'
    + '.oc-table th,.oc-table td{padding:.625em 1em;text-align:start;vertical-align:middle;border-bottom:1px solid color-mix(in srgb,var(--border) 40%,transparent)}'
    + '.oc-table th{font-weight:600}.oc-table td{color:color-mix(in srgb,var(--foreground) 90%,transparent)}'
    + '.oc-table tr:last-child>td{border-bottom:0}.oc-table .oc-num{text-align:end}'
    + `.oc-field{display:flex;flex-direction:column;gap:6px;min-width:0;font-size:${rem(0.8125)};font-weight:500}`
    + '.oc-field .oc-muted{font-weight:400}'
    + `.oc-input{box-sizing:border-box;width:100%;min-width:0;height:${rem(2)};margin:0;padding:0 ${rem(0.625)};border:0;border-radius:${radius(0.4375)};background-color:var(--oc-field-bg);box-shadow:inset 0 0 0 .5px ${wash(16)};color:var(--card-foreground);caret-color:var(--primary);font:inherit;font-size:${rem(0.84375)};font-weight:400;line-height:1.45;outline:none}`
    + '.oc-input::placeholder{color:var(--muted-foreground)}'
    + `.oc-input:focus{box-shadow:inset 0 0 0 1px ${wash(45)}}`
    + '.oc-input[aria-invalid=true]{box-shadow:inset 0 0 0 1px var(--destructive)}'
    + '.oc-input:disabled{opacity:.5;cursor:default}'
    + `textarea.oc-input{height:auto;min-height:${rem(4)};padding:${rem(0.5)} ${rem(0.625)};resize:vertical}`
    + `select.oc-input{appearance:none;-webkit-appearance:none;padding-inline-end:${rem(1.75)};background-image:${CHEVRON};background-position:calc(100% - ${rem(1.0625)}) 50%,calc(100% - ${rem(0.75)}) 50%;background-size:5px 5px;background-repeat:no-repeat;cursor:pointer}`
    + `select.oc-input:dir(rtl){background-position:${rem(0.75)} 50%,${rem(1.0625)} 50%}`
    + `.oc-switch{--oc-knob:12px;appearance:none;-webkit-appearance:none;position:relative;flex:none;box-sizing:border-box;width:28px;height:16px;margin:0;border:2px solid transparent;border-radius:999px;background-color:${wash(16)};background-clip:border-box;vertical-align:middle;cursor:pointer;transition:background-color .15s}`
    + `.oc-switch:hover:where(:enabled){background-color:${wash(22)}}`
    + '.oc-switch::before{content:"";position:absolute;top:0;inset-inline-start:0;width:var(--oc-knob);height:var(--oc-knob);border-radius:50%;background-color:var(--muted-foreground);transition:transform .15s}'
    + '.oc-switch:checked{background-color:var(--foreground)}'
    + '.oc-switch:checked::before{background-color:var(--oc-ink);transform:translateX(var(--oc-knob))}'
    + '.oc-switch:checked:dir(rtl)::before{transform:translateX(calc(var(--oc-knob) * -1))}'
    + `.oc-switch:disabled{opacity:.5;cursor:default}.oc-switch:focus-visible{${FOCUS_LINE};outline-offset:1.5px}`
    + `.oc-segmented{display:inline-flex;width:fit-content;max-width:100%;gap:2px;padding:2px;box-sizing:border-box;overflow-x:auto;border-radius:${radius(0.5625)};background-color:${wash(5)}}`
    + `.oc-segmented>button{display:inline-flex;align-items:center;justify-content:center;gap:6px;flex:none;height:${rem(1.75)};padding:0 ${rem(0.625)};border:0;border-radius:${radius(0.4375)};background:transparent;color:var(--muted-foreground);font:inherit;font-size:${rem(0.8125)};font-weight:500;white-space:nowrap;cursor:pointer;transition:color .16s,background-color .16s,box-shadow .16s}`
    + '.oc-segmented>button:hover:where(:enabled){color:var(--foreground)}.oc-segmented>button:disabled{opacity:.5;cursor:default}'
    + `.oc-segmented>button:focus-visible{${FOCUS_LINE};outline-offset:-1.5px}`
    + `.oc-segmented>button[aria-pressed=true]{background-color:var(--oc-raised-bg);box-shadow:inset 0 0 0 .5px ${wash(11)},0 1px 2px 0 rgb(0 0 0 / .07);color:var(--card-foreground)}`
    + `@media (pointer:coarse){.oc-switch{--oc-knob:16px;width:36px;height:20px}.oc-button,.oc-input,.oc-segmented>button{min-height:${rem(2.25)}}.oc-switch::after{content:"";position:absolute;inset:-8px}}`
    + '@media (prefers-reduced-motion:reduce){.oc-option,.oc-button,.oc-switch,.oc-switch::before,.oc-segmented>button{transition:none}.oc-button[data-oc-sending]::after{animation-duration:2.4s}}'
    + '@media (forced-colors:active){.oc-switch{border:2px solid ButtonText}.oc-option,.oc-button,.oc-input,.oc-segmented{border:1px solid ButtonText}.oc-button[data-oc-sending]{-webkit-text-fill-color:Canvas}'
    + '.oc-option[aria-pressed=true],.oc-segmented>button[aria-pressed=true],.oc-switch:checked{forced-color-adjust:none;border-color:Highlight;background-color:Highlight;color:HighlightText}'
    + '.oc-switch::before{forced-color-adjust:none;background-color:ButtonText}.oc-switch:checked::before{background-color:HighlightText}'
    + '.oc-option:focus-visible,.oc-button:focus-visible,.oc-input:focus,.oc-switch:focus-visible,.oc-segmented>button:focus-visible{outline:2px solid Highlight}}';

const SCROLLBAR_THUMB = 'color-mix(in srgb,var(--foreground) 18%,transparent)';
const SCROLLBAR_THUMB_HOVER = 'color-mix(in srgb,var(--foreground) 36%,transparent)';
const SCROLLBAR_CSS = 'html::-webkit-scrollbar{width:0;height:10px;background:transparent}html::-webkit-scrollbar-corner,html::-webkit-scrollbar-track{background:transparent}'
    + 'html::-webkit-scrollbar-thumb{background-color:transparent;border:2px solid transparent;border-radius:6px;background-clip:padding-box}'
    + `html[data-oc-pointer]::-webkit-scrollbar-thumb{background-color:${SCROLLBAR_THUMB}}html[data-oc-pointer]::-webkit-scrollbar-thumb:hover{background-color:${SCROLLBAR_THUMB_HOVER}}`
    + `@media (pointer:coarse){html::-webkit-scrollbar-thumb{background-color:${SCROLLBAR_THUMB}}}`
    + `@supports not selector(::-webkit-scrollbar){html{scrollbar-width:thin;scrollbar-color:transparent transparent}html[data-oc-pointer]{scrollbar-color:${SCROLLBAR_THUMB} transparent}`
    + `@media (pointer:coarse){html{scrollbar-color:${SCROLLBAR_THUMB} transparent}}}`;
const CHAT_QUOTE_CAPSULE_CSS = '.oc-chat-quote-capsules{position:absolute;top:0;left:0;width:0;height:0;pointer-events:none;z-index:2147483646}'
    + '.oc-chat-quote-capsule{position:absolute;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;height:18px;min-width:0;min-height:0;margin:0;padding:0;border:0;border-radius:999px;background-color:var(--oc-quote-mark);color:var(--primary-foreground);font-family:var(--font-sans);font-size:10px;font-weight:600;line-height:1;font-variant-numeric:tabular-nums;white-space:nowrap;cursor:pointer;pointer-events:auto;user-select:none;-webkit-user-select:none;box-shadow:0 1px 2px color-mix(in srgb,var(--foreground) 14%,transparent)}';

const BASE_CSS = 'html{background:transparent;color:var(--foreground);font-family:var(--font-sans);font-size:var(--oc-text,14px);line-height:1.5;-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%;overflow-x:auto;overscroll-behavior-x:none}'
    + SCROLLBAR_CSS
    + 'body{margin:0}a{color:var(--primary)}code,kbd,pre,samp{font-family:var(--font-mono)}img,svg,video,canvas,iframe,object,embed{max-width:100%;box-sizing:border-box}'
    + `:where(html[data-oc-image-preview]) :where(img[src^="data:image/"i]:not([src^="data:image/svg"i]):not([aria-hidden="true"])){cursor:zoom-in}:where(html[data-oc-image-preview]) :where(${IMAGE_INTERACTIVE_SELECTOR}) :where(img),:where(html[data-oc-image-preview]) :where(img):where(${IMAGE_INTERACTIVE_SELECTOR}){cursor:inherit}`
    + '::highlight(oc-chat-quote){background-color:color-mix(in srgb,var(--oc-quote-mark) 16%,transparent);text-decoration-line:underline;text-decoration-color:var(--oc-quote-mark);text-decoration-thickness:2px;text-underline-offset:2px}'
    + '::highlight(oc-chat-quote-focus){background-color:color-mix(in srgb,var(--oc-quote-mark) 27%,transparent);text-decoration-line:underline;text-decoration-color:var(--oc-quote-mark);text-decoration-thickness:3px;text-underline-offset:2px}'
    + '::highlight(oc-chat-quote-flash){background-color:color-mix(in srgb,var(--oc-quote-mark) 34%,transparent);text-decoration-line:underline;text-decoration-color:var(--oc-quote-mark);text-decoration-thickness:4px;text-underline-offset:2px}'
    + CHAT_QUOTE_CAPSULE_CSS
    + OPTION_CSS
    + KIT_CSS;

const CSS_VARIABLE_NAME = /^--[a-z0-9-]+$/;
const sanitizeCssValue = (value: string): string => value.replace(/[;{}<>]/g, '');

const themeDeclarations = (theme: HtmlRenderTheme): string => Object.entries(theme.variables)
    .filter(([name]) => CSS_VARIABLE_NAME.test(name))
    .map(([name, value]) => `${name}:${sanitizeCssValue(value)};`)
    .join('');

function themeCss(theme: HtmlRenderTheme): string {
    return `:root{color-scheme:${theme.appearance};${themeDeclarations(theme)}}${BASE_CSS}`;
}

export function htmlRenderSchemeCss(light: HtmlRenderTheme, dark: HtmlRenderTheme): string {
    return `:root{color-scheme:light dark;${themeDeclarations(light)}}`
        + `@media (prefers-color-scheme:dark){:root{${themeDeclarations(dark)}}}${BASE_CSS}`;
}

const ANNOTATION_BRIDGE = `(function(C){window.addEventListener("message",function(e){var d=e.data,t,r,m=function(x){return String(x&&x.message||x);};`
    + 'if(e.source!==window.parent||!d||d.channel!==C||d.type!=="eval"||typeof d.id!=="string"||typeof d.code!=="string")return;'
    + 'r=function(k,v){try{window.parent.postMessage({channel:C,type:"result",id:d.id,ok:k,value:v},"*");}catch(x){window.parent.postMessage({channel:C,type:"result",id:d.id,ok:false,value:m(x)},"*");}};'
    + 'try{t=(0,eval)(d.code);}catch(x){r(false,m(x));return;}'
    + `Promise.resolve(t).then(function(v){r(true,v===undefined?null:v);},function(x){r(false,m(x));});});})(${JSON.stringify(PREVIEW_BRIDGE_CHANNEL)});`;

const SCRIPT_ERROR_WATCH = `var EE=[],EL=0,EF=0,EP=function(m){if(!EL&&EE.length<${SCRIPT_ERROR_MAX_COUNT})EE.push(m.slice(0,${SCRIPT_ERROR_MAX_LENGTH}));},`
    + `ER=function(){if(EF)window.parent.postMessage({type:${JSON.stringify(SCRIPT_ERROR_MESSAGE)},errors:EE},"*");};`
    + `window.addEventListener("error",function(e){EP(String(e.message||"Script error"));});`
    + `window.addEventListener("unhandledrejection",function(e){var r;try{r=String(e.reason);}catch(x){r="a rejected promise";}EP("Uncaught (in promise) "+r);});`
    + `window.addEventListener("load",function(){setTimeout(function(){if(EL)return;EL=1;if(EE.length)setTimeout(function(){EF=!document.querySelector(${JSON.stringify(ANSWER_CONTROLS)});ER();},${SCRIPT_ERROR_SETTLE_MS});});});`
    + `window.addEventListener("message",function(e){var d=e.data;if(e.source===window.parent&&d&&d.type===${JSON.stringify(ANSWER_STATE_MESSAGE)}&&d.waiting===true)ER();});`;

const BOOTSTRAP_SCRIPT = `(function(){var s=document.getElementById("oc-html-render-theme");if(!s||window.parent===window)return;document.documentElement.setAttribute("data-oc-image-preview","");var B=${JSON.stringify(BASE_CSS)};`
    + SCRIPT_ERROR_WATCH
    + `window.addEventListener("message",function(e){var d=e.data;if(e.source!==window.parent||!d||d.type!==${JSON.stringify(THEME_MESSAGE)}||!d.variables||typeof d.variables!=="object")return;var c=":root{color-scheme:"+(d.appearance==="light"?"light":"dark")+";";for(var k in d.variables){if(/^--[a-z0-9-]+$/.test(k))c+=k+":"+String(d.variables[k]).replace(/[;{}<>]/g,"")+";";}s.textContent=c+"}"+B;});`
    + `window.addEventListener("message",function(e){var d=e.data;if(e.source!==window.parent||!d||d.type!==${JSON.stringify(POINTER_MESSAGE)})return;if(d.over===true)document.documentElement.setAttribute("data-oc-pointer","");else document.documentElement.removeAttribute("data-oc-pointer");});`
    + `document.addEventListener("click",function(e){var t=e.target,a=t&&t.closest?t.closest("a[href]"):null,u;if(!a)return;try{u=new URL(a.getAttribute("href"),document.baseURI);}catch(x){return;}if(!/^https?:$/.test(u.protocol))return;e.preventDefault();window.parent.postMessage({type:${JSON.stringify(OPEN_LINK_MESSAGE)},url:u.href},"*");},true);`
    + `var IN=function(){},IM=function(m){if(m&&m.tagName==="IMG")m.addEventListener("click",IN);},IS=function(m){var u=m&&(m.currentSrc||m.getAttribute("src")||"");return u.length<=${IMAGE_DATA_URL_MAX_LENGTH}&&${SAFE_RENDER_IMAGE_SRC}.test(u)?u:"";},`
    + `IP=function(m){return !!m&&m.tagName==="IMG"&&m.isConnected&&m.complete&&m.naturalWidth>0&&m.getAttribute("aria-hidden")!=="true"&&!(m.closest&&m.closest(${JSON.stringify(IMAGE_INTERACTIVE_SELECTOR)}))&&!!IS(m);};`
    + `document.addEventListener("load",function(e){IM(e.target);},true);document.addEventListener("DOMContentLoaded",function(){var a=document.querySelectorAll("img"),i;for(i=0;i<a.length;i++)IM(a[i]);});`
    + `window.addEventListener("click",function(e){var t=e.target,g=window.getSelection(),f;if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||g&&!g.isCollapsed||!IP(t))return;`
    + `f=function(v){var a,l=[],i,k=-1,u,n,c=0;if(v!==e)return;window.removeEventListener("click",f);if(e.defaultPrevented||!IP(t))return;`
    + `a=document.querySelectorAll("img");for(i=0;i<a.length&&l.length<${IMAGE_MAX_COUNT};i++){if(!IP(a[i]))continue;u=IS(a[i]);if(c+u.length>${IMAGE_GALLERY_MAX_TOTAL_LENGTH})continue;if(a[i]===t)k=l.length;c+=u.length;n=(a[i].alt||a[i].title||"").trim().slice(0,${IMAGE_TITLE_MAX_LENGTH});l.push(n?{src:u,title:n}:{src:u});}`
    + `if(k<0){u=IS(t);n=(t.alt||t.title||"").trim().slice(0,${IMAGE_TITLE_MAX_LENGTH});l=[n?{src:u,title:n}:{src:u}];k=0;}`
    + `window.parent.postMessage({type:${JSON.stringify(OPEN_IMAGE_MESSAGE)},images:l,index:k},"*");};window.addEventListener("click",f);setTimeout(function(){window.removeEventListener("click",f);});},true);`
    + ANNOTATION_BRIDGE
    + `var h,HP=false,G=0,HN=0,HT=null,HS=new WeakMap(),HW=0,HA=function(){clearTimeout(HW);HW=setTimeout(function(){HT=null;z();},${HTML_RENDER_QUIET_MS});},HX=function(b){var k=b.getBoundingClientRect();return k.top<=1&&Math.abs(k.bottom-window.innerHeight)<=1;},`
    + `HG=function(v,d,r,m){var H=window.innerHeight,f=v>r.clientHeight-1,t=HT,l=[],n=0,i,b,q,s,x,c;if(t&&t.w){if(m)HA();return v>=H+1?v:-H;}if(t&&t.h===H){if(!t.l)return -t.v;t.l=t.l.filter(function(e){e[1]=e[0].scrollHeight-e[0].clientHeight;e[2]=e[0].clientHeight;n=Math.max(n,e[1]);return e[1]>1;});if(t.l.length){t.n=n;t.v=H+n;return Math.max(v,t.v);}t=null;n=0;}`
    + `for(i=0;i<P.length&&!f;i++)f=getComputedStyle(P[i]).position==="fixed"&&HX(P[i]);`
    + `if(t&&t.l&&H>t.h){for(i=0;i<t.l.length;i++){b=t.l[i][0];q=t.l[i][1];c=HS.get(b)||0;s=!f?-1:b.scrollHeight-b.clientHeight<q?1:b.clientHeight<=t.l[i][2]?-1:m&&c<3?3:c===3?4:c===2||c===4?-1:2;if(s===3)x=1;HS.set(b,s);if(s>0)n=Math.max(n,q);}if(x){HT={h:H,w:1};HA();return -H;}`
    + `if(n<t.n&&t.h+n!==H){HN++;HT={h:H,v:t.h+n};return -HT.v;}n=0;}HT=null;if(!f||v>=H+1)return v;`
    + `for(i=-1;i<SC.length;i++){b=i<0?d:SC[i];if(!b)continue;s=HS.get(b);q=b.scrollHeight-b.clientHeight;if(s<0||q<=1)continue;`
    + `if(!s){c=getComputedStyle(b).overflowY;if(HN>=${HTML_RENDER_MAX_FAILED_TRIES}||!c||c==="visible")continue;x=HX(b);c=/^(?:scroll|auto)$/.test(c);if(!(x&&c||(x||c)&&(H<${HTML_RENDER_CONTAINED_TRY_BELOW}||!document.getElementById(${JSON.stringify(CONTAINED_MARK_ID)}))))continue;}l.push([b,q,b.clientHeight]);n=Math.max(n,q);}`
    + `if(!n||H>=${HTML_RENDER_MAX_HEIGHT})return v;HT={h:H,v:H+n,n:n,l:l};return HT.v;},`
    + `Y=function(){var i=window.innerHeight-document.documentElement.clientHeight;return i&&Math.max(i,G);},z=function(){QA(0);var r=document.documentElement,d=document.body,v=r.scrollHeight>r.clientHeight?r.scrollHeight:r.getBoundingClientRect().height,m=N,i,b,g;`
    + `if(d&&!/^(?:hidden|clip|scroll|auto)$/.test(getComputedStyle(d).overflowY)){b=d.getBoundingClientRect();b=b.top+window.scrollY+(d.clientTop+d.scrollHeight)*(d.offsetHeight?b.height/d.offsetHeight:1);if(b>v)v=b;}if(N){N=0;W();}`
    + `for(i=0;i<P.length;i++){b=P[i].getBoundingClientRect();if(getComputedStyle(P[i]).position==="absolute"&&(b.width||b.height)&&b.bottom+window.scrollY>v)v=b.bottom+window.scrollY;}`
    + `g=HG(v,d,r,m);v=Math.abs(g);i=Y();v=Math.abs(v-window.innerHeight)<1?window.innerHeight:Math.ceil(v);if(g>0&&i&&!(i===G&&v===window.innerHeight))v+=i;G=i;r.style.overflowY=v>window.innerHeight+1?"auto":"hidden";b=!!(HT&&HT.l);if(v===h&&b===HP)return;i=h&&!b&&!HP&&v===window.innerHeight;if(i)return;h=v;HP=b;window.parent.postMessage({type:b?${JSON.stringify(TRY_SIZE_MESSAGE)}:${JSON.stringify(SIZE_MESSAGE)},height:v},"*");};window.addEventListener("resize",z);window.addEventListener("message",function(e){if(e.source!==window.parent||!e.data||e.data.type!==${JSON.stringify(REPORT_SIZE_MESSAGE)})return;h=undefined;requestAnimationFrame(z);});`
    + `if(window.ResizeObserver){var o=new ResizeObserver(z);o.observe(document.documentElement);document.addEventListener("DOMContentLoaded",function(){if(document.body)o.observe(document.body);});}`
    + `document.addEventListener("DOMContentLoaded",z);window.addEventListener("load",z);`
    + `var SE=function(n){var e=n&&(n.nodeType===1?n:n.parentElement);if(!e)return false;if(e.tagName==="INPUT")return /^(?:text|search|url|tel|email|password|number)$/.test(e.type);if(e.tagName==="TEXTAREA")return true;return !/^(?:SELECT|BUTTON)$/.test(e.tagName)&&!!e.isContentEditable;},`
    + `SA=function(){var e=document.activeElement;while(e&&e.shadowRoot&&e.shadowRoot.activeElement)e=e.shadowRoot.activeElement;return e;},`
    + `SR=new WeakSet(),SV=null,SI=function(v){var e=document.activeElement;if(v===SV)return;SV=v;while(e&&e.shadowRoot){if(!SR.has(e.shadowRoot)){SR.add(e.shadowRoot);e.shadowRoot.addEventListener("focusin",SI);}e=e.shadowRoot.activeElement;}if(SE(SA()))SF(1);},`
    + `SL="",ST=0,SD=0,SF=function(f){clearTimeout(ST);ST=0;var s=window.getSelection(),d=!!f&&SE(SA()),t=s&&!SE(SA())&&!SE(s.anchorNode)&&!SE(s.focusNode)?s.toString().trim().slice(0,${HTML_RENDER_SELECTION_MAX_LENGTH}):"",r={top:0,left:0,width:0,height:0},b,a=null;`
    + `if(t&&s.rangeCount){b=s.getRangeAt(0).getBoundingClientRect();r={top:b.top,left:b.left,width:b.width,height:b.height};a=AK(s.getRangeAt(0));}else t="";`
    + `if(t===SL&&!(f&&t)&&!d)return;SL=t;window.parent.postMessage({type:${JSON.stringify(SELECTION_MESSAGE)},text:t,rect:r,anchor:a,dismiss:d},"*");};`
    + `document.addEventListener("focusin",SI);`
    + `document.addEventListener("selectionchange",function(){if(SD)return;clearTimeout(ST);ST=setTimeout(SF,200);});`
    + `document.addEventListener("mousedown",function(){SD=1;},true);document.addEventListener("mouseup",function(){SD=0;clearTimeout(ST);ST=setTimeout(function(){SF(1);},10);},true);`
    + `window.addEventListener("keydown",function(e){var f;if(e.key!=="Escape"||!SL||!e.isTrusted||e.isComposing)return;f=function(v){window.removeEventListener("keydown",f);if(v!==e||e.defaultPrevented)return;window.parent.postMessage({type:${JSON.stringify(SELECTION_ESCAPE_MESSAGE)}},"*");};`
    + `window.addEventListener("keydown",f);setTimeout(function(){window.removeEventListener("keydown",f);});},true);`
    + `var AM=[],AR=[],AF=0,AT=function(){return document.body?document.body.textContent||"":"";},`
    + `AO=function(n,o){var r=document.createRange();r.setStart(document.body,0);r.setEnd(n,o);return r.toString().length;},`
    + `AK=function(g){var b=document.body,t,x,a,e;if(!b||!b.contains(g.startContainer)||!b.contains(g.endContainer))return null;t=AT();a=AO(g.startContainer,g.startOffset);e=AO(g.endContainer,g.endOffset);x=t.slice(a,e);`
    + `if(!x.trim()||x.length>${HTML_RENDER_SELECTION_MAX_LENGTH})return null;return{text:x,prefix:t.slice(Math.max(0,a-32),a),suffix:t.slice(e,e+32),start:a};},`
    + `AL=function(t,a){var o=[],i=a.text?t.indexOf(a.text):-1,c;for(;i!==-1&&o.length<200;i=t.indexOf(a.text,i+1))o.push(i);if(o.length<2)return o.length?o[0]:-1;if(!a.prefix&&!a.suffix)return -1;`
    + `c=o.filter(function(i){return i>=a.prefix.length&&t.startsWith(a.prefix,i-a.prefix.length)&&t.startsWith(a.suffix,i+a.text.length);});return c.length?c.reduce(function(m,i){return Math.abs(i-a.start)<Math.abs(m-a.start)?i:m;}):-1;},`
    + `AQ=function(a){var s=AL(AT(),a),e=s+a.text.length,g=document.createRange(),w,n,o=0,k=0,l;if(s<0)return null;w=document.createTreeWalker(document.body,4);`
    + `while(n=w.nextNode()){l=n.data.length;if(!k&&s<o+l){g.setStart(n,s-o);k=1;}if(k&&e<=o+l){g.setEnd(n,e-o);return g;}o+=l;}return null;},`
    + `AV=function(m){var a=m&&m.anchor;return!!a&&typeof a.text==="string"&&typeof a.prefix==="string"&&typeof a.suffix==="string"&&typeof a.start==="number"&&isFinite(a.start);},`
    + `AW=function(m){var n;if(!AV(m)||typeof m.id!=="string"||typeof m.readOnly!=="boolean")return false;if(m.number===undefined)return m.readOnly===true;n=m.number;return typeof n==="number"&&isFinite(n)&&Math.floor(n)===n&&n>0;},`
    + `AH=function(n,r){if(!window.Highlight||!window.CSS||!CSS.highlights)return;if(r.length)CSS.highlights.set(n,new Highlight(...r));else CSS.highlights.delete(n);},`
    + `AP=function(){var m=[],f=[],i,r;AR=[];for(i=0;i<AM.length;i++){r=AQ(AM[i].anchor);if(!r)continue;AR.push({id:AM[i].id,number:AM[i].number,range:r});m.push(r);if(AM[i].focused)f.push(r);}AH("oc-chat-quote",m);AH("oc-chat-quote-focus",f);},`
    + `QP=(${createQuoteCapsulePlacer.toString()})(),QM=null,QN=null,QK="",QW=0,QT=0,`
    + `QG=function(){var d=document.documentElement,x=window.scrollX||0,y=window.scrollY||0,w={left:-x,right:Math.max(d.scrollWidth,d.clientWidth)-x},v={top:-y,bottom:Math.max(d.scrollHeight,window.innerHeight)-y},a=[],i,l;`
    + `for(i=0;i<AR.length;i++){l=AR[i].number&&QP.lineOf(AR[i].range);if(l)a.push({id:AR[i].id,number:AR[i].number,line:l.line,rtl:l.rtl,text:w,column:w,limits:v});}return a;},`
    + `QC=function(p){var e=document.createElement("button");e.type="button";e.className="oc-chat-quote-capsule";e.setAttribute("data-oc-quote-capsule",p.id);e.style.left=p.left+(window.scrollX||0)+"px";e.style.top=p.top+(window.scrollY||0)+"px";e.style.width=p.width+"px";e.textContent=p.number;`
    + `e.addEventListener("click",function(v){v.stopPropagation();for(var i=0;i<AR.length;i++)if(AR[i].id===p.id)MQ(p.id,AR[i].range.getBoundingClientRect());});return e;},`
    + `QD=function(f){var a=QG(),x=window.scrollX||0,y=window.scrollY||0,k=a.map(function(n){var l=n.line;return[n.id,l.left+x,l.top+y,l.right+x,l.bottom+y,n.text.right+x].map(function(v){return typeof v==="number"?Math.round(v*10):v;}).join(" ");}).join("\\n"),p;`
    + `if(!f&&k===QK)return;QK=k;p=QP.place(document.body,a);if(p.length){if(!QM){QM=document.createElement("div");QM.className="oc-chat-quote-capsules";QM.setAttribute("data-oc-quote-capsules","");}`
    + `QM.replaceChildren.apply(QM,p.map(QC));if(!QM.isConnected)document.documentElement.appendChild(QM);}else if(QM)QM.remove();if(QN)QN.takeRecords();},`
    + `QA=function(w){if(!AM||!AM.length)return;QW|=w;if(!QT)QT=setTimeout(function(){var w=QW;QT=QW=0;if(!document.body)return;if(w&1)AP();QD(w&2);},100);},`
    + `QS=function(l){var w=0,s=new Set(),a,i;for(i=0;i<l.length;i++){if(l[i].type!=="attributes")w|=1;s.add(l[i].target.nodeType===1?l[i].target:l[i].target.parentElement);}if(s.size>20)return w|2;a=QG();`
    + `if(a.length)s.forEach(function(e){if(e&&QP.isWithinReach(e.getBoundingClientRect(),a))w|=2;});return w;},`
    + `MQ=function(i,b){window.parent.postMessage({type:${JSON.stringify(MARK_CLICK_MESSAGE)},id:i,rect:{top:b.top,left:b.left,width:b.width,height:b.height}},"*");};`
    + `window.addEventListener("message",function(e){var d=e.data,g;if(e.source!==window.parent||!d)return;`
    + `if(d.type===${JSON.stringify(CLEAR_SELECTION_MESSAGE)}){SL="";clearTimeout(ST);g=window.getSelection();if(g&&!SE(SA()))g.removeAllRanges();}`
    + `else if(d.type===${JSON.stringify(MARKS_MESSAGE)}&&Array.isArray(d.marks)){AM=d.marks.filter(AW);AP();QD(1);}`
    + `else if(d.type===${JSON.stringify(REVEAL_MESSAGE)}&&AV({id:"",anchor:d.anchor})){g=AQ(d.anchor);if(!g)return;(g.startContainer.parentElement||document.body).scrollIntoView({block:"center",inline:"nearest"});`
    + `AH("oc-chat-quote-flash",[g]);clearTimeout(AF);AF=setTimeout(function(){AH("oc-chat-quote-flash",[]);},${HTML_RENDER_FLASH_DURATION_MS});}});`
    + `QN=new MutationObserver(function(l){if(AM.length)QA(QS(l));});QN.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributeFilter:["style","class","hidden","open"]});`
    + `["load","scroll","transitionend","animationend"].forEach(function(n){document.addEventListener(n,function(){QA(0);},{capture:true,passive:true});});`
    + `document.addEventListener("click",function(e){var g=window.getSelection(),x=e.clientX,y=e.clientY,i,j,c,b=null,k="";if(!AR.length||g&&!g.isCollapsed)return;`
    + `for(i=0;i<AR.length&&!b;i++){c=AR[i].range.getClientRects();for(j=0;j<c.length;j++){if(x>=c[j].left&&x<=c[j].right&&y>=c[j].top&&y<=c[j].bottom){k=AR[i].id;b=AR[i].range.getBoundingClientRect();break;}}}`
    + `MQ(k,b||{top:y,left:x,width:0,height:0});});`
    + `var GX=null,GY=null,GU=function(t){for(var e=t&&t.nodeType===1?t:t&&t.parentElement;e&&e!==document.documentElement&&e!==document.body;e=e.parentElement){if(e.scrollTop>0&&/^(?:auto|scroll)$/.test(getComputedStyle(e).overflowY))return 1;}e=document.scrollingElement;return e&&e.scrollTop>0?1:0;},`
    + `GS=function(d){window.parent.postMessage({type:${JSON.stringify(SCROLL_MESSAGE)},direction:d},"*");};`
    + `window.addEventListener("wheel",function(e){if(e.isTrusted&&!e.defaultPrevented&&!e.ctrlKey&&e.deltaY<0&&!GU(e.target))GS("up");},{passive:true});`
    + `window.addEventListener("touchstart",function(e){var t=e.touches[0];GX=t?t.clientX:null;GY=t?t.clientY:null;},{passive:true});`
    + `window.addEventListener("touchmove",function(e){var t=e.touches[0],x,y,dx,dy;if(!t||GX===null||GY===null)return;x=t.clientX;y=t.clientY;dx=x-GX;dy=y-GY;GX=x;GY=y;`
    + `if(!e.isTrusted||e.defaultPrevented||Math.abs(dy)<=Math.abs(dx))return;if(dy<0)GS("down");else if(!GU(e.target))GS("up");},{passive:true});`
    + `var P=[],SC=[],Q=0,N=1,C=function(e){for(var a=e.parentElement;a&&a!==document.body;a=a.parentElement){var o=getComputedStyle(a);if(o.overflowX!=="visible"||o.overflowY!=="visible")return 1;}return 0;},`
    + `W=function(){P=[];SC=[];var a=document.body?document.body.getElementsByTagName("*"):[];for(var i=0;i<a.length&&i<5000;i++){var o=getComputedStyle(a[i]),p=o.position;if((p==="absolute"||p==="fixed")&&!C(a[i]))P.push(a[i]);if(o.overflowY!=="visible"&&o.overflowY)SC.push(a[i]);}},`
    + `F=function(){Q=0;if(N||Y()!==G)z();var w=document.documentElement.clientWidth;for(var i=0;i<P.length;i++){var e=P[i],x=e.__ocx||0,y=e.__ocy||0,r=e.getBoundingClientRect(),l=r.left-x,g=r.right-x,t=r.top-y,b=r.bottom-y,nx=0,ny=0;if(!r.width&&!r.height)continue;`
    + `if(g>0&&l<w&&r.width<=w){if(g>w)nx=w-g;if(l+nx<0)nx=-l;}if(t<0&&b>0)ny=-t;if(nx!==x||ny!==y){e.__ocx=nx;e.__ocy=ny;e.style.translate=nx||ny?nx+"px "+ny+"px":"";}}},`
    + `U=function(r){if(r)N=1;if(!Q)Q=requestAnimationFrame(F);};`
    + `new MutationObserver(function(m){for(var i=0;i<m.length;i++)if(m[i].type==="childList"||m[i].attributeName==="class")N=1;U(0);}).observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:["style","class"]});`
    + `["mouseover","click","touchstart","scroll","resize"].forEach(function(n){window.addEventListener(n,function(){U(0);},{capture:true,passive:true});});document.addEventListener("DOMContentLoaded",function(){U(1);});})();`;

export interface HtmlRenderAnswerState {
    waiting: boolean;
    answer: JsonValue | null;
    declining?: boolean;
}

export const SENDING_BUTTON_SCRIPT = 'var PT=null,PB=function(){return PT;},PE=function(e){var t=e.type==="click"?e.target:null;PT=t&&t.closest?t.closest(".oc-button"):null;},'
    + 'SB=function(b,on){if(!b)return;if(on){b.setAttribute("data-oc-sending","");b.setAttribute("aria-busy","true");}else if(b.hasAttribute("data-oc-sending")){b.removeAttribute("data-oc-sending");b.removeAttribute("aria-busy");}};'
    + 'document.addEventListener("click",PE,true);document.addEventListener("keydown",PE,true);';

const ANSWER_SCRIPT = `(function(){if(window.parent===window)return;var S=JSON.parse(document.getElementById("oc-html-render-answer").textContent),I=0,R={},DL=S.declineLabel||"Decline",D=null;${SENDING_BUTTON_SCRIPT}`
    + `var DP=function(){var a,b;if(D){D.disabled=!S.waiting||Object.keys(R).length>0;D.style.visibility=S.waiting||S.declining?"":"hidden";SB(D,S.declining===true);}if(!S.waiting)return;`
    + `a=document.querySelectorAll(".oc-button:not([data-oc-decline])");b=a[a.length-1];`
    + `if(!b){if(D&&D.parentNode)D.parentNode.removeChild(D);window.parent.postMessage({type:${JSON.stringify(DECLINE_PLACED_MESSAGE)},placed:false},"*");return;}`
    + `if(!D){D=document.createElement("button");D.type="button";D.className="oc-button";D.setAttribute("data-oc-decline","");D.textContent=DL;`
    + `D.addEventListener("click",function(){if(!S.waiting||D.disabled)return;D.disabled=true;window.parent.postMessage({type:${JSON.stringify(DECLINE_MESSAGE)}},"*");});}`
    + `D.disabled=Object.keys(R).length>0;if(b.nextElementSibling!==D){var p=b.parentElement,c=p?getComputedStyle(p):null;`
    + `if(c&&!p.hasAttribute("data-oc-actions")&&((c.display.indexOf("flex")>=0&&c.flexDirection.indexOf("column")===0)||c.display.indexOf("grid")>=0)){var w=document.createElement("div"),bs=getComputedStyle(b);`
    + `w.setAttribute("data-oc-actions","");w.style.cssText="display:flex;align-items:center;flex-wrap:wrap";w.style.alignSelf=bs.alignSelf;w.style.justifySelf=bs.justifySelf;p.insertBefore(w,b);w.appendChild(b);}`
    + `b.insertAdjacentElement("afterend",D);}window.parent.postMessage({type:${JSON.stringify(DECLINE_PLACED_MESSAGE)},placed:true},"*");};`
    + `var o=window.openchamber={answer:S.answer===null?undefined:S.answer,submit:function(data,summary){return new Promise(function(res,rej){`
    + `if(!S.waiting)return rej(new Error("This page is not waiting for an answer"));`
    + `if(navigator.userActivation&&!navigator.userActivation.isActive)return rej(new Error("openchamber.submit works only from a click"));`
    + `if(typeof summary!=="string"||!summary.trim())return rej(new Error("summary is required: the choice in a few words"));`
    + `var id=++I,v=data===undefined?null:data;R[id]={res:res,rej:rej,data:v,button:PB()};SB(R[id].button,true);if(D)D.disabled=true;`
    + `try{window.parent.postMessage({jsonrpc:"2.0",id:id,method:"ui/message",params:{role:"user",content:[{type:"text",text:summary}],_meta:{"openchamber/data":v}}},"*");}catch(x){SB(R[id].button,false);delete R[id];DP();rej(x);}});}};`
    + `window.addEventListener("message",function(e){var d=e.data,r;if(e.source!==window.parent||!d)return;`
    + `if(d.type===${JSON.stringify(ANSWER_STATE_MESSAGE)}){S={waiting:d.waiting===true,answer:d.answer===undefined?null:d.answer,declining:d.declining===true};o.answer=S.answer===null?undefined:S.answer;DP();return;}`
    + `if(d.jsonrpc!=="2.0"||!R[d.id])return;r=R[d.id];delete R[d.id];SB(r.button,false);`
    + `if(d.error)r.rej(new Error(String(d.error.message||"The answer was not sent")));else{S={waiting:false,answer:r.data};o.answer=r.data;r.res();}DP();});`
    + `if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",DP);else DP();window.addEventListener("load",DP);})();`;

const scriptJson = (value: HtmlRenderAnswerState & { declineLabel: string }): string => JSON.stringify(value).replace(/</g, '\\u003c');

const blankNonMarkup = (html: string): string => html.replace(
    /<!--[\s\S]*?(?:-->|$)|<(script|style|textarea|title|template|noscript)\b[\s\S]*?(?:<\/\1\s*>|$)/gi,
    (match) => ' '.repeat(match.length),
);

export function buildHtmlRenderDocument(
    html: string,
    theme: HtmlRenderTheme,
    { contained = false, answerState = { waiting: false, answer: null }, declineLabel = 'Decline' }: {
        contained?: boolean;
        answerState?: HtmlRenderAnswerState;
        declineLabel?: string;
    } = {},
): string {
    return insertHeadMarkup(html, [
        `<style id="oc-html-render-theme">${themeCss(theme)}</style>`,
        contained ? `<style>html{overscroll-behavior:none}</style><meta id="${CONTAINED_MARK_ID}">` : '',
        `<script>${SANDBOX_STORAGE_SCRIPT}${BOOTSTRAP_SCRIPT}</script>`,
        `<script type="application/json" id="oc-html-render-answer">${scriptJson({ ...answerState, declineLabel })}</script>`,
        `<script>${ANSWER_SCRIPT}</script>`,
    ].join(''));
}

export function insertHeadMarkup(html: string, markup: string): string {
    const scan = blankNonMarkup(html);
    const bootstrap = [
        /<meta\s[^>]*charset/i.test(scan.slice(0, 4096)) ? '' : '<meta charset="utf-8">',
        /<meta\s[^>]*name\s*=\s*["']?viewport/i.test(scan) ? '' : '<meta name="viewport" content="width=device-width, initial-scale=1">',
        markup,
    ].join('');
    const headOpen = /<head(?:\s[^>]*)?>/i.exec(scan);
    if (headOpen) {
        const at = headOpen.index + headOpen[0].length;
        return html.slice(0, at) + bootstrap + html.slice(at);
    }
    const htmlOpen = /<html(?:\s[^>]*)?>/i.exec(scan);
    if (htmlOpen) {
        const at = htmlOpen.index + htmlOpen[0].length;
        return `${html.slice(0, at)}<head>${bootstrap}</head>${html.slice(at)}`;
    }
    const doctype = /^\s*<!doctype[^>]*>/i.exec(scan);
    if (doctype) {
        const at = doctype[0].length;
        return `${html.slice(0, at)}<head>${bootstrap}</head>${html.slice(at)}`;
    }
    return `<!doctype html><head>${bootstrap}</head>${html}`;
}

export const htmlRenderThemeMessage = (theme: HtmlRenderTheme) => ({ type: THEME_MESSAGE, ...theme });

export const htmlRenderReportSizeMessage = () => ({ type: REPORT_SIZE_MESSAGE });

export const htmlRenderPointerMessage = (over: boolean) => ({ type: POINTER_MESSAGE, over });

export const htmlRenderAnswerStateMessage = (state: HtmlRenderAnswerState) => ({ type: ANSWER_STATE_MESSAGE, ...state });

type JsonRpcId = number | string;

export const htmlRenderSubmitReply = (id: JsonRpcId, error?: string) => (error === undefined
    ? { jsonrpc: '2.0', id, result: {} }
    : { jsonrpc: '2.0', id, error: { code: -32000, message: error } });

export const htmlRenderClearSelectionMessage = () => ({ type: CLEAR_SELECTION_MESSAGE });

const pageAnchor = ({ text, prefix, suffix, start }: ChatQuoteAnchor) => ({ text, prefix, suffix, start });

export const htmlRenderMarksMessage = (marks: readonly HtmlRenderMark[]) => ({
    type: MARKS_MESSAGE,
    marks: marks.map(({ id, anchor, focused, number, readOnly }) => {
        const mark: HtmlRenderMark = { id, anchor: pageAnchor(anchor), focused, readOnly };
        if (number !== undefined) mark.number = number;
        return mark;
    }),
});

export const htmlRenderRevealMessage = (anchor: ChatQuoteAnchor) => ({ type: REVEAL_MESSAGE, anchor: pageAnchor(anchor) });

export interface HtmlRenderSubmission {
    summary: string;
    data: JsonValue;
}

const jsonObject = z.record(z.string(), z.json());
const MAX_PAGE_ANSWER_DATA_LENGTH = 16_000;

const dataWithNote = (data: JsonValue, note: string): JsonValue => {
    if (data === null) return { note };
    const fields = jsonObject.safeParse(data);
    if (!fields.success || 'note' in fields.data) return data;
    const merged = { ...fields.data, note };
    return JSON.stringify(merged).length > MAX_PAGE_ANSWER_DATA_LENGTH ? data : merged;
};

export function withPageNote(submission: HtmlRenderSubmission, note: string, noteLabel: string): HtmlRenderSubmission {
    const trimmed = note.trim();
    if (!trimmed) return submission;
    const noteLine = `\n${noteLabel}: ${trimmed}`;
    const head = submission.summary.slice(0, Math.max(0, MAX_PAGE_SUMMARY_LENGTH - noteLine.length));
    return { summary: pageAnswerSummary(`${head}${noteLine}`), data: dataWithNote(submission.data, trimmed) };
}

const selectionRectSchema = z.object({
    top: z.number().finite(),
    left: z.number().finite(),
    width: z.number().finite().min(0),
    height: z.number().finite().min(0),
});

const pageAnchorSchema = z.object({
    text: z.string().min(1).max(HTML_RENDER_SELECTION_MAX_LENGTH),
    prefix: z.string().max(64),
    suffix: z.string().max(64),
    start: z.number().int().min(0),
});

export interface HtmlRenderImage {
    src: string;
    title?: string;
}

const renderImageSchema = z.object({
    src: z.string().max(IMAGE_DATA_URL_MAX_LENGTH).regex(SAFE_RENDER_IMAGE_SRC),
    title: z.string().max(IMAGE_TITLE_MAX_LENGTH).optional(),
});

type HtmlRenderFrameMessage =
    | { kind: 'size'; height: number }
    | { kind: 'try-size'; height: number }
    | { kind: 'open-link'; url: string }
    | { kind: 'open-image'; images: HtmlRenderImage[]; index: number }
    | { kind: 'submit'; id: JsonRpcId; submission: HtmlRenderSubmission }
    | { kind: 'selection'; text: string; rect: z.infer<typeof selectionRectSchema>; anchor?: Omit<ChatQuoteAnchor, 'page'>; dismiss?: boolean }
    | { kind: 'selection-escape' }
    | { kind: 'mark-click'; id: string; rect: z.infer<typeof selectionRectSchema> }
    | { kind: 'scroll'; direction: FrameScrollDirection }
    | { kind: 'decline' }
    | { kind: 'decline-placed'; placed: boolean }
    | { kind: 'script-error'; errors: string[] };

export interface HtmlRenderMark {
    id: string;
    anchor: ChatQuoteAnchor;
    focused: boolean;
    number?: number;
    readOnly: boolean;
}

const frameMessageSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal(SIZE_MESSAGE), height: z.number().positive() }),
    z.object({ type: z.literal(TRY_SIZE_MESSAGE), height: z.number().positive() }),
    z.object({ type: z.literal(OPEN_LINK_MESSAGE), url: z.string().regex(/^https?:\/\//i) }),
    z.object({
        type: z.literal(OPEN_IMAGE_MESSAGE),
        images: z.array(renderImageSchema).min(1).max(IMAGE_MAX_COUNT),
        index: z.number().int().min(0),
    }),
    z.object({
        type: z.literal(SELECTION_MESSAGE),
        text: z.string().max(HTML_RENDER_SELECTION_MAX_LENGTH),
        rect: selectionRectSchema,
        dismiss: z.boolean().optional(),
        anchor: pageAnchorSchema.nullish().catch(null),
    }),
    z.object({ type: z.literal(SELECTION_ESCAPE_MESSAGE) }),
    z.object({ type: z.literal(MARK_CLICK_MESSAGE), id: z.string().max(200), rect: selectionRectSchema }),
    z.object({ type: z.literal(SCROLL_MESSAGE), direction: z.enum(['up', 'down']) }),
    z.object({ type: z.literal(DECLINE_MESSAGE) }),
    z.object({ type: z.literal(DECLINE_PLACED_MESSAGE), placed: z.boolean() }),
    z.object({
        type: z.literal(SCRIPT_ERROR_MESSAGE),
        errors: z.array(z.string().max(SCRIPT_ERROR_MAX_LENGTH)).min(1).max(SCRIPT_ERROR_MAX_COUNT),
    }),
]);

const uiMessageSchema = z.object({
    jsonrpc: z.literal('2.0'),
    id: z.union([z.number(), z.string().max(64)]),
    method: z.literal('ui/message'),
    params: z.object({
        role: z.literal('user'),
        content: z.array(z.object({ type: z.literal('text'), text: z.string() })).min(1),
        _meta: z.object({ 'openchamber/data': z.json().optional() }).optional(),
    }),
});

const openImageTagSchema = z.object({ type: z.literal(OPEN_IMAGE_MESSAGE) });

const openImageHeaderSchema = z.object({
    type: z.literal(OPEN_IMAGE_MESSAGE),
    images: z.array(z.object({ src: z.string().max(IMAGE_DATA_URL_MAX_LENGTH) })).min(1).max(IMAGE_MAX_COUNT),
    index: z.number().int().min(0),
});

export function isHtmlRenderOpenImageMessage(event: Pick<MessageEvent, 'data'>): boolean {
    return openImageTagSchema.safeParse(event.data).success;
}

export function readHtmlRenderFrameMessage(event: Pick<MessageEvent, 'data'>): HtmlRenderFrameMessage | null {
    const submit = uiMessageSchema.safeParse(event.data);
    if (submit.success) {
        const { id, params } = submit.data;
        return {
            kind: 'submit',
            id,
            submission: {
                summary: params.content.map((block) => block.text).join('\n').trim(),
                data: params._meta?.['openchamber/data'] ?? null,
            },
        };
    }
    if (isHtmlRenderOpenImageMessage(event)) {
        const header = openImageHeaderSchema.safeParse(event.data);
        if (!header.success || header.data.index >= header.data.images.length) return null;
        let totalLength = 0;
        for (const item of header.data.images) {
            totalLength += item.src.length;
            if (totalLength > IMAGE_GALLERY_MAX_TOTAL_LENGTH) return null;
        }
    }
    const parsed = frameMessageSchema.safeParse(event.data);
    if (!parsed.success) return null;
    const message = parsed.data;
    if (message.type === SIZE_MESSAGE) return { kind: 'size', height: message.height };
    if (message.type === TRY_SIZE_MESSAGE) return { kind: 'try-size', height: message.height };
    if (message.type === OPEN_LINK_MESSAGE) return { kind: 'open-link', url: message.url };
    if (message.type === OPEN_IMAGE_MESSAGE) {
        if (message.index >= message.images.length) return null;
        return { kind: 'open-image', images: message.images, index: message.index };
    }
    if (message.type === SELECTION_MESSAGE) {
        const text = message.text.trim();
        const selection: Extract<HtmlRenderFrameMessage, { kind: 'selection' }> = { kind: 'selection', text, rect: message.rect };
        if (text && message.anchor) selection.anchor = message.anchor;
        if (!text && message.dismiss) selection.dismiss = true;
        return selection;
    }
    if (message.type === SELECTION_ESCAPE_MESSAGE) return { kind: 'selection-escape' };
    if (message.type === MARK_CLICK_MESSAGE) return { kind: 'mark-click', id: message.id, rect: message.rect };
    if (message.type === SCROLL_MESSAGE) return { kind: 'scroll', direction: message.direction };
    if (message.type === DECLINE_MESSAGE) return { kind: 'decline' };
    if (message.type === DECLINE_PLACED_MESSAGE) return { kind: 'decline-placed', placed: message.placed };
    if (message.type === SCRIPT_ERROR_MESSAGE) return { kind: 'script-error', errors: message.errors };
    return null;
}

export const clampHtmlRenderHeight = (height: number): number => (
    Math.min(HTML_RENDER_MAX_HEIGHT, Math.max(HTML_RENDER_MIN_HEIGHT, Math.ceil(height)))
);

export function htmlRenderFileName(title: string): string {
    const name = title
        .replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120)
        .trim();
    return `${name || 'page'}.html`;
}
