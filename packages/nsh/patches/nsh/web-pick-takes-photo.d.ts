import "nsh";
import "nsh/test";

declare module "nsh" {
  interface PickImagesOptions {
    capture?: boolean | null;
  }
}

declare module "nsh/test" {
  interface PickRequest {
    capture: boolean;
  }
}
