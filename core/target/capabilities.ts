/**
 * Возможности проекта. Список собран из публичного API (`@plasma-media/kiln-core/api`):
 * примитивы, управление потоком и хуки. `virtualList` и `focus` заменяют примитивы
 * `VirtualList` и `FocusGroup`; `routes`, `translations`, `timers` — возможности проекта.
 * Функции каталога JS сюда пока не входят.
 */
export const capabilities = [
  "Box", "Text", "Image", "Svg", "Button", "Input", "Scroll", "Overlay",
  "Show", "Switch", "Match", "For", "Loading", "Errored",
  "useQuery", "useInfiniteQuery", "useTranslation", "useNavigate", "useGoBack",
  "useBackHandler", "useKeyHandler", "useRouteParams", "useSearch", "useRouteContext", "logFrame",
  "usePlatform", "useTvMode", "useWindowClass", "setTvMode", "createContext", "useContext", "useQueryClient",
  "routes", "translations", "timers", "virtualList", "focus", "inlineStyle", "placeholder", "fontFace",
] as const;
export type Capability = typeof capabilities[number];