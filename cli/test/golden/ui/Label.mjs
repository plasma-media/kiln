import { template as _$template } from "@solidjs/web";
import { insert as _$insert } from "@solidjs/web";
import { readShallow as _$readShallow } from "@solidjs/web";
import { className as _$className } from "@solidjs/web";
import { effect as _$effect } from "@solidjs/web";
var _tmpl$ = /* @__PURE__ */ _$template(`<div data-kiln-ui><span data-kiln-ui>`);
const styles = { "row": "kiln_c_a880df68bb722fa3c1273180" };
export function Label(props


 ) {
	var _el$ = _tmpl$();
	var _el$2 = _el$.firstChild;
	_$insert(_el$2, () => {
		return props.label;
	});
	_$insert(_el$, () => {
		return props.children;
	}, null);
	_$effect(() => _$readShallow(styles.row), (_v$, _$p) => {
		_$className(_el$, _v$, _$p);
	});
	return _el$;
}
