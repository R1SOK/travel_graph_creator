# Frontend Template

Стартовый шаблон фронтенда по структуре текущего проекта.

## Стек

- Vite
- React 18
- TypeScript
- styled-components
- react-router-dom
- TanStack Query
- Feature-Sliced style structure: `app`, `pages`, `shared`

## Запуск

```bash
npm install
npm run dev
```

## Проверки

```bash
npm run build
npm run lint
```

## Структура

```text
src/
  app/
    providers/
    routing/
    styles/
  pages/
  shared/
    api/
    ui/
```

## Сквозные проверки интерфейса

```bash
npx playwright install chromium
npm run test:e2e
```

Проверка запускает Vite и Chromium, а ответы API подставляет из тестовых данных.
