import "openchamber-native";

declare module "openchamber-native" {
  interface DataModule {
    registerSession(id: string, directory: string): void;
  }
}
