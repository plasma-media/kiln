import { memo as _$memo } from "@solidjs/web";
import { createComponent as _$createComponent } from "@solidjs/web";
import { Box as __kilnBox, Text as __kilnText } from "../../ui-primitives.tsx";
export function Label(props


 ) {
	return _$createComponent(__kilnBox, { get children() {
		return [_$createComponent(__kilnText, { get children() {
			return props.label;
		} }), _$memo(() => {
			return props.children;
		})];
	} });
}
