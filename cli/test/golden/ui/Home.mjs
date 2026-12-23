import { template as _$template } from "@solidjs/web";
import { insert as _$insert } from "@solidjs/web";
import { createComponent as _$createComponent } from "@solidjs/web";
import { readShallow as _$readShallow } from "@solidjs/web";
import { className as _$className } from "@solidjs/web";
import { effect as _$effect } from "@solidjs/web";
import { setAttribute as _$setAttribute } from "@solidjs/web";
var _tmpl$ = /* @__PURE__ */ _$template(`<div data-kiln-ui id=poster>`);
import { Button as __kilnButton } from "../../ui-primitives.tsx";
const styles = {
	"root": "kiln_c_e3efb4cefd28bdbe761bfb5a",
	"expanded": "kiln_c_da631e132a9daf95995154a0"
};
export function Home(props       ) {
	var _el$ = _tmpl$();
	_$insert(_el$, _$createComponent(__kilnButton, { get children() {
		return props.label;
	} }));
	_$effect(() => {
		return {
			e: props.label,
			t: _$readShallow([styles.root, { [styles.expanded]: Boolean(props.label) }])
		};
	}, ({ e, t }, _p$) => {
		e !== _p$?.e && _$setAttribute(_el$, "aria-label", e);
		_$className(_el$, t, _p$?.t);
	});
	/* Ё😀 */ return _el$;
}
