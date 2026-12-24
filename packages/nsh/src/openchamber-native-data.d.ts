import "openchamber-native";

declare module "openchamber-native" {
  interface DataModule {
    openNewSession(id: string, directory: string): void;
    registerSession(id: string, directory: string): void;
  }
}
