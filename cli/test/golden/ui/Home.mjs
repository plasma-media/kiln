import { createComponent as _$createComponent } from "@solidjs/web";
import { Box as __kilnBox, Button as __kilnButton } from "../../ui-primitives.tsx";
const styles = {
	"root": "kiln_c_e3efb4cefd28bdbe761bfb5a",
	"expanded": "kiln_c_da631e132a9daf95995154a0"
};
export function Home(props       ) {
	/* Ё😀 */ return _$createComponent(__kilnBox, {
		get title() {
			return props.label;
		},
		get "class"() {
			return [styles.root, { [styles.expanded]: Boolean(props.label) }];
		},
		id: "poster",
		get children() {
			return _$createComponent(__kilnButton, { get title() {
				return props.label;
			} });
		}
	});
}
