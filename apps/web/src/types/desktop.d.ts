export {};
declare global {
  interface Window {
    emimapDesktop?: {
      readonly version: string;
      openJimi(): Promise<{ok:boolean; message?:string}>;
      readHardware(): Promise<{ok:boolean; info?:Record<string,string>; message?:string}>;
      connection(): Promise<{url:string; online:boolean}>;
      setConnection(url:string): Promise<{ok:boolean; message:string}>;
    };
  }
}
