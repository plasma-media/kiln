import { template as _$template } from "@solidjs/web";
import { insert as _$insert } from "@solidjs/web";
import { createComponent as _$createComponent } from "@solidjs/web";
import { readShallow as _$readShallow } from "@solidjs/web";
import { className as _$className } from "@solidjs/web";
import { effect as _$effect } from "@solidjs/web";
import { setAttribute as _$setAttribute } from "@solidjs/web";
var _tmpl$ = /* @__PURE__ */ _$template(`<span data-kiln-ui>`);
var _tmpl$2 = /* @__PURE__ */ _$template(`<div data-kiln-ui><img data-kiln-ui>`);
import { Button as __kilnButton, Input as __kilnInput, Scroll as __kilnScroll, For as __kilnFor } from "../../ui-primitives.tsx";
import { FocusGroup as __kilnFocusGroup } from "../../ui-focus.tsx";
import { Show as __kilnShow, Switch as __kilnSwitch, Match as __kilnMatch } from "solid-js";
const styles = {
	"layer": "kiln_c_0736c326cb407a8cf9da9e1e",
	"scroller": "kiln_c_fe212f5d4e496e1db60f2983",
	"root": "kiln_c_1f8c286af319f1d164c7beef"
};
import { createEffect, createMemo, createSignal, flush, onCleanup, untrack } from "solid-js";
import { increment } from "../../logic/model/increment.mjs";
import { Label } from "./Label.tsx";
export function Controls(props


 ) {
	const [count, setCount] = createSignal        (0);
	const [text, setText] = createSignal        ("");
	const next = createMemo(() => increment(count()));
	const change = () => {
		setCount((value) => increment(value));
		flush();
	};
	createEffect(() => count(), (value) => {
		untrack(() => value);
	});
	onCleanup(() => {});
	return _$createComponent(__kilnFocusGroup, {
		get "class"() {
			return styles.root;
		},
		get children() {
			return [
				_$createComponent(Label, {
					get label() {
						return props.label;
					},
					get children() {
						var _el$ = _tmpl$();
						_$insert(_el$, next);
						return _el$;
					}
				}),
				_$createComponent(__kilnButton, {
					onClick: change,
					get children() {
						return props.label;
					}
				}),
				_$createComponent(__kilnInput, {
					get value() {
						return text();
					},
					onInput: (value) => {
						setText(value);
						flush();
					}
				}),
				_$createComponent(__kilnSwitch, {
					get fallback() {
						var _el$7 = _tmpl$();
						_$insert(_el$7, () => {
							return props.label;
						});
						return _el$7;
					},
					get children() {
						return [_$createComponent(__kilnMatch, {
							get when() {
								return count() === 1;
							},
							get children() {
								var _el$2 = _tmpl$();
								_$insert(_el$2, count);
								return _el$2;
							}
						}), _$createComponent(__kilnMatch, {
							get when() {
								return count() === 2;
							},
							get children() {
								var _el$3 = _tmpl$();
								_$insert(_el$3, next);
								return _el$3;
							}
						})];
					}
				}),
				_$createComponent(__kilnShow, {
					get when() {
						return count() > 0;
					},
					get fallback() {
						var _el$8 = _tmpl$();
						_$insert(_el$8, () => {
							return props.label;
						});
						return _el$8;
					},
					get children() {
						var _el$4 = _tmpl$();
						_$insert(_el$4, next);
						return _el$4;
					}
				}),
				_$createComponent(__kilnShow, {
					get when() {
						return count();
					},
					keyed: true,
					get children() {
						var _el$5 = _tmpl$2();
						var _el$6 = _el$5.firstChild;
						_$effect(() => {
							return {
								e: _$readShallow(styles.layer),
								t: props.image,
								a: props.label
							};
						}, ({ e, t, a }, _p$) => {
							_$className(_el$5, e, _p$?.e);
							t !== _p$?.t && _$setAttribute(_el$6, "src", t);
							a !== _p$?.a && _$setAttribute(_el$6, "alt", a);
						});
						return _el$5;
					}
				}),
				_$createComponent(__kilnScroll, {
					tag: "div",
					direction: "y",
					get "class"() {
						return styles.scroller;
					},
					get children() {
						return [
							_$createComponent(__kilnFor, {
								each: [1, 2],
								keyed: (item) => item,
								children: (item) => (() => {
									var _el$9 = _tmpl$();
									_$insert(_el$9, item);
									return _el$9;
								})()
							}),
							_$createComponent(__kilnFor, {
								each: [5, 6],
								children: (item) => (() => {
									var _el$10 = _tmpl$();
									_$insert(_el$10, item);
									return _el$10;
								})()
							}),
							_$createComponent(__kilnFor, {
								each: [3, 4],
								keyed: false,
								children: (item, index) => (() => {
									var _el$11 = _tmpl$();
									_$insert(_el$11, () => {
										return item() + index;
									});
									return _el$11;
								})()
							})
						];
					}
				})
			];
		}
	});
}
