import { createComponent as _$createComponent } from "@solidjs/web";
import { Text as __kilnText, Image as __kilnImage, Button as __kilnButton, Input as __kilnInput, Scroll as __kilnScroll, Overlay as __kilnOverlay, FocusGroup as __kilnFocusGroup, For as __kilnFor } from "../../ui-primitives.tsx";
import { Show as __kilnShow, Switch as __kilnSwitch, Match as __kilnMatch } from "solid-js";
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
	return _$createComponent(__kilnFocusGroup, { get children() {
		return [
			_$createComponent(Label, {
				get label() {
					return props.label;
				},
				get children() {
					return _$createComponent(__kilnText, { get children() {
						return next();
					} });
				}
			}),
			_$createComponent(__kilnButton, {
				onClick: change,
				get title() {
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
					return _$createComponent(__kilnText, { get children() {
						return props.label;
					} });
				},
				get children() {
					return [_$createComponent(__kilnMatch, {
						get when() {
							return count() === 1;
						},
						get children() {
							return _$createComponent(__kilnText, { get children() {
								return count();
							} });
						}
					}), _$createComponent(__kilnMatch, {
						get when() {
							return count() === 2;
						},
						get children() {
							return _$createComponent(__kilnText, { get children() {
								return next();
							} });
						}
					})];
				}
			}),
			_$createComponent(__kilnShow, {
				get when() {
					return count() > 0;
				},
				get fallback() {
					return _$createComponent(__kilnText, { get children() {
						return props.label;
					} });
				},
				get children() {
					return _$createComponent(__kilnText, { get children() {
						return next();
					} });
				}
			}),
			_$createComponent(__kilnShow, {
				get when() {
					return count();
				},
				keyed: true,
				get children() {
					return _$createComponent(__kilnOverlay, { get children() {
						return _$createComponent(__kilnImage, {
							get src() {
								return props.image;
							},
							get alt() {
								return props.label;
							}
						});
					} });
				}
			}),
			_$createComponent(__kilnScroll, { get children() {
				return [
					_$createComponent(__kilnFor, {
						each: [1, 2],
						keyed: (item) => item,
						children: (item) => _$createComponent(__kilnText, { get children() {
							return item();
						} })
					}),
					_$createComponent(__kilnFor, {
						each: [5, 6],
						children: (item) => _$createComponent(__kilnText, { children: item })
					}),
					_$createComponent(__kilnFor, {
						each: [3, 4],
						keyed: false,
						children: (item, index) => _$createComponent(__kilnText, { get children() {
							return item() + index;
						} })
					})
				];
			} })
		];
	} });
}
