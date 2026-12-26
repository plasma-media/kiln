import { createFileRoute } from "@plasma-media/kiln";
import { Plain } from "../Plain";

export const Route = createFileRoute("/")({ component: Plain });
