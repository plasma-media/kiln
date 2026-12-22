# Тестовая Главная на Kiln (`kiln-home`)

Автономная сборка тестовой Главной (`app.plasmatv.proto.kiln`) через штатный Gradle-плагин Kiln (`app.kiln.android`) из TSX (`web/src/screens/Home.tsx`), CSS Modules (`Home.module.css`), маршрута (`web/src/routes/index.ts`) и переносимой логики (`web/src/data/fixture.ts`).

```sh
./gradlew -p bench/ui-proto/kiln-home assembleRelease --no-daemon
```
