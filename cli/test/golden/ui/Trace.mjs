import { template as _$template } from "@solidjs/web";
import { insert as _$insert } from "@solidjs/web";
import { createComponent as _$createComponent } from "@solidjs/web";
import { mergeProps as _$mergeProps } from "@solidjs/web";
var _tmpl$ = /* @__PURE__ */ _$template(`<span data-kiln-ui>`);
import { Button as __kilnButton, For as __kilnFor } from "../../ui-primitives.tsx";
import { FocusGroup as __kilnFocusGroup } from "../../ui-focus.tsx";
import { Show as __kilnShow } from "solid-js";
import { createEffect, createMemo, createSignal, flush, merge, omit, onCleanup, untrack } from "solid-js";
import { pending } from "../../logic/model/pending.mjs";
const styles = { "row": "kiln_c_4c8b92c3ea8c6376d3c3ff94" };




export function Trace(props            ) {
	const merged = merge({ label: "" }, props);
	const branchProps = omit(merged, "label");
	const log = untrack(() => props.record);
	const [value, setValue] = createSignal        (0);
	const [effect, setEffect] = createSignal        (0);
	const [branch, setBranch] = createSignal        (0);
	const [noise, setNoise] = createSignal        (0);
	const twice = createMemo(() => value() * 2);
	const rows = createMemo(() => value() === 0 ? [0, 9] : [9, value()]);
	createEffect(() => effect() + untrack(noise), (current) => {
		log("apply", current);
		return () => log("cleanup", current);
	});
	onCleanup(() => log("screen", 0));
	const advance = () => {
		setValue((old) => old + 1);
		setValue((old) => old * 2);
		log("before", value());
		flush();
		log("after", twice());
	};
	return _$createComponent(__kilnFocusGroup, { get children() {
		return [
			_$createComponent(__kilnButton, {
				id: "advance",
				onClick: advance,
				onFocus: () => log("focus", 1),
				onBlur: () => log("blur", 1),
				get children() {
					return merged.label;
				}
			}),
			_$createComponent(__kilnButton, {
				id: "noise",
				onClick: () => {
					setNoise(1);
					flush();
				},
				onFocus: () => log("focus", 2),
				onBlur: () => log("blur", 2),
				get children() {
					return merged.label;
				}
			}),
			_$createComponent(__kilnButton, {
				id: "effect",
				onClick: () => {
					setEffect((old) => old + 1);
					flush();
				},
				get children() {
					return merged.label;
				}
			}),
			_$createComponent(__kilnButton, {
				id: "branch",
				onClick: () => {
					setBranch((old) => old + 1);
					flush();
				},
				get children() {
					return merged.label;
				}
			}),
			_$createComponent(__kilnButton, {
				id: "close",
				onClick: () => {
					setBranch(0);
					flush();
				},
				get children() {
					return merged.label;
				}
			}),
			_$createComponent(__kilnButton, {
				id: "async",
				onClick: async (signal             ) => {
					log("started", 0);
					try {
						await pending(signal);
						log("completed", 0);
					} finally {
						log("finished", 0);
					}
				},
				get children() {
					return merged.label;
				}
			}),
			_$createComponent(__kilnShow, {
				get when() {
					return branch();
				},
				keyed: true,
				children: (key) => _$createComponent(TraceBranch, _$mergeProps(branchProps, { value: key }))
			}),
			_$createComponent(__kilnFor, {
				get each() {
					return rows();
				},
				keyed: (item) => item,
				children: (item) => _$createComponent(TraceRow, {
					get keyValue() {
						return item();
					},
					record: log
				})
			})
		];
	} });
}
export function TraceBranch(props


 ) {
	const log = untrack(() => props.record);
	const value = untrack(() => props.value);
	onCleanup(() => log("branch", value));
	var _el$ = _tmpl$();
	_$insert(_el$, () => {
		return props.value;
	});
	return _el$;
}
function TraceRow(props


 ) {
	const log = untrack(() => props.record);
	const [clicks, setClicks] = createSignal        (0);
	return _$createComponent(__kilnButton, {
		get id() {
			return String(props.keyValue);
		},
		get "class"() {
			return styles.row;
		},
		onClick: () => {
			setClicks((value) => value + 1);
			flush();
			log("row", clicks());
		},
		get children() {
			var _el$2 = _tmpl$();
			_$insert(_el$2, () => {
				return props.keyValue;
			});
			return _el$2;
		}
	});
}
