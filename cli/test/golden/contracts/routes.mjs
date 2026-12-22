import { createSignal, onCleanup } from "solid-js";
import { createBrowserRouter, routeHref } from "@plasma-media/kiln-runtime-web";

export const routes = JSON.parse("[\n  {\n    \"component\": {\n      \"file\": \"domain/Screens.tsx\",\n      \"name\": \"Home\"\n    },\n    \"history\": true,\n    \"params\": [],\n    \"parent\": null,\n    \"path\": \"/\",\n    \"search\": {},\n    \"span\": {\n      \"end\": 104,\n      \"file\": \"pages/index.ts\",\n      \"start\": 63\n    }\n  },\n  {\n    \"component\": {\n      \"file\": \"domain/Screens.tsx\",\n      \"name\": \"Player\"\n    },\n    \"history\": false,\n    \"params\": [],\n    \"parent\": \"/\",\n    \"path\": \"/player\",\n    \"search\": {},\n    \"span\": {\n      \"end\": 130,\n      \"file\": \"pages/player.ts\",\n      \"start\": 65\n    }\n  },\n  {\n    \"component\": {\n      \"file\": \"domain/Screens.tsx\",\n      \"name\": \"Search\"\n    },\n    \"history\": true,\n    \"params\": [],\n    \"parent\": \"/\",\n    \"path\": \"/search\",\n    \"search\": {\n      \"q\": {\n        \"kind\": \"string\",\n        \"optional\": true\n      }\n    },\n    \"span\": {\n      \"end\": 140,\n      \"file\": \"pages/search.ts\",\n      \"start\": 65\n    }\n  },\n  {\n    \"component\": {\n      \"file\": \"domain/Screens.tsx\",\n      \"name\": \"Settings\"\n    },\n    \"history\": true,\n    \"params\": [],\n    \"parent\": \"/\",\n    \"path\": \"/settings\",\n    \"search\": {},\n    \"span\": {\n      \"end\": 120,\n      \"file\": \"pages/settings.ts\",\n      \"start\": 67\n    }\n  },\n  {\n    \"component\": {\n      \"file\": \"domain/Screens.tsx\",\n      \"name\": \"Details\"\n    },\n    \"history\": true,\n    \"params\": [\n      \"id\"\n    ],\n    \"parent\": \"/\",\n    \"path\": \"/title/$id\",\n    \"search\": {\n      \"from\": {\n        \"kind\": \"string\",\n        \"optional\": true\n      },\n      \"page\": {\n        \"kind\": \"number\",\n        \"optional\": true\n      },\n      \"preview\": {\n        \"kind\": \"boolean\",\n        \"optional\": true\n      }\n    },\n    \"span\": {\n      \"end\": 192,\n      \"file\": \"pages/title/$id.ts\",\n      \"start\": 69\n    }\n  }\n]\n");

export function href(destination) {
  return routeHref(routes, destination);
}

export function createRouter(browser = window, options) {
  const router = createBrowserRouter(routes, browser, options);
  const [entry, setEntry] = createSignal(router.current);
  const unsubscribe = router.subscribe(value => setEntry(value));
  const dispose = router.dispose;
  const register = router.useBackHandler;
  return Object.assign(router, {
    entry,
    useBackHandler(handle, depth) {
      onCleanup(register(handle, depth));
    },
    dispose() {
      unsubscribe();
      dispose();
    }
  });
}
