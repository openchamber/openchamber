import "nsh/types";

declare module "nsh/types" {
  interface WebViewHostProps {
    dataPartition?: string;
  }

  interface WebViewRef {
    setColorScheme(scheme: "light" | "dark" | "system"): void;
  }
}
