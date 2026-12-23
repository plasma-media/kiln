import "@plasma-media/kiln-core/api";

declare module "@plasma-media/kiln-core/api" {
  interface PlatformRegistry { web: true; tizen: true; webos: true }
}
