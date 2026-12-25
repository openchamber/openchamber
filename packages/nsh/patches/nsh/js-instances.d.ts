import "nsh/desktop";

declare module "nsh/desktop" {
  export interface InstancesModule {
    readonly id: number;
    readonly data: string | undefined;
    start(data?: string): number;
    stop(id?: number): void;
  }
  export const Instances: InstancesModule | undefined;
}
