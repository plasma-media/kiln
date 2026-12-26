import { createFileRoute } from "@plasma-media/kiln";
import Home from "../Default";

export const Route = createFileRoute("/default")({ component: Home });
