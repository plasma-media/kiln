import { createComponent as _$createComponent } from "@solidjs/web";
import { mergeProps as _$mergeProps } from "@solidjs/web";
import { Text as __kilnText, Button as __kilnButton, FocusGroup as __kilnFocusGroup, For as __kilnFor } from "../../ui-primitives.tsx";
import { Show as __kilnShow } from "solid-js";
import { createEffect, createMemo, createSignal, flush, merge, omit, onCleanup, untrack } from "solid-js";
import { pending } from "../../logic/model/pending.mjs";
const styles = { "row": "kiln_c_4c8b92c3ea8c6376d3c3ff94" };




export function Trace(props            ) {
	const merged = merge({ label: "" }, props);
	const branchProps = omit(merged, "label");
	const log = props.record;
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
				get title() {
					return merged.label;
				},
				onClick: advance,
				onFocus: () => log("focus", 1),
				onBlur: () => log("blur", 1)
			}),
			_$createComponent(__kilnButton, {
				id: "noise",
				get title() {
					return merged.label;
				},
				onClick: () => {
					setNoise(1);
					flush();
				},
				onFocus: () => log("focus", 2),
				onBlur: () => log("blur", 2)
			}),
			_$createComponent(__kilnButton, {
				id: "effect",
				get title() {
					return merged.label;
				},
				onClick: () => {
					setEffect((old) => old + 1);
					flush();
				}
			}),
			_$createComponent(__kilnButton, {
				id: "branch",
				get title() {
					return merged.label;
				},
				onClick: () => {
					setBranch((old) => old + 1);
					flush();
				}
			}),
			_$createComponent(__kilnButton, {
				id: "close",
				get title() {
					return merged.label;
				},
				onClick: () => {
					setBranch(0);
					flush();
				}
			}),
			_$createComponent(__kilnButton, {
				id: "async",
				get title() {
					return merged.label;
				},
				onClick: async (signal             ) => {
					log("started", 0);
					try {
						await pending(signal);
						log("completed", 0);
					} finally {
						log("finished", 0);
					}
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
	const log = props.record;
	const value = props.value;
	onCleanup(() => log("branch", value));
	return _$createComponent(__kilnText, { get children() {
		return props.value;
	} });
}
function TraceRow(props


 ) {
	const log = props.record;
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
			return _$createComponent(__kilnText, { get children() {
				return props.keyValue;
			} });
		}
	});
}
