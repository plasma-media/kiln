# Эталонный прототип на чистом Jetpack Compose (`reference-compose`)

> **Происхождение:** скопировано из `plasma-tv:experiments/ui-proto/compose/` (коммит `49a4489beee29cb9ecb1fdb0fff4ae01a128072b`, только ветка `reference` + общий `main`, без flavor `tsx`).
> **Лицензия:** GPLv3, стенд, не входит в библиотеку Kiln.

Автономная сборка эталонного APK (`app.plasmatv.proto.compose`):

```sh
./gradlew -p bench/ui-proto/reference-compose assembleRelease --no-daemon
```

> **Примечание для честного сравнения (KILN-09):** в эталон добавлены те же файлы шрифта Inter (`inter_regular/medium/semibold/bold.ttf`, OFL) через `LocalTextStyle` в `ProtoApp.kt`, чтобы оба APK использовали один шрифт; вся остальная разметка, логика, скримы и фокус эталона не менялись.
