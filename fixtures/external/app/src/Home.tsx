import styles from "./Home.module.css";
import { inner } from "./api/fav";
import { local } from "./lib/fav";
import { title } from "@lib/index";
import { mark } from "@other/fav";
import { suffix } from "../../lib/suffix";
import { Badge } from "@lib/Badge";
import shared from "@lib/card.module.css";
import own from "@app/ui/home.module.css";

export function Home() {
  const label = [inner(), local(), title(), mark(), suffix()].join(" ");
  return <div class={[styles.row, own.root, shared.card]}><span>{label}</span><Badge caption={label} /></div>;
}
