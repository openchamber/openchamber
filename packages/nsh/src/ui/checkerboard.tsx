import { computed, Image, token, View } from "nsh";

const tiles = (width: number, height: number, square: number) => {
  const half = square / 2;
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><pattern id="p" width="${square}" height="${square}" patternUnits="userSpaceOnUse"><path d="M${half} 0h${half}v${half}h-${half}zM0 ${half}h${half}v${half}h-${half}z"/></pattern></defs><rect width="100%" height="100%" fill="url(#p)"/></svg>`,
  )}`;
};
export function Checkerboard(props: { width: number; height: number; square: number }) {
  const src = computed(() => tiles(Math.max(1, Math.round(props.width)), Math.max(1, Math.round(props.height)), props.square));
  return (
    <View class="pointer-events-none absolute inset-0 bg-background" accessibilityElementsHidden>
      <Image src={src()} class="h-full w-full" style={{ objectFit: "fill", tintColor: token("foreground"), opacity: 0.14 }} />
    </View>
  );
}
