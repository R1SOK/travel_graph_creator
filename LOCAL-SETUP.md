# Локальный запуск

Адрес: http://localhost:8080

В директории проекта, при запущенном Docker Desktop:

```sh
./local-compose.sh up -d --build --wait
```

Остановить (данные PostgreSQL сохраняются):

```sh
./local-compose.sh down
```

Статус и журналы:

```sh
./local-compose.sh ps
./local-compose.sh logs --tail=100
```

Настройки хранятся в `.env` и не попадают в Git. Порт задаётся через `APP_PORT`.

Планировщик обращается напрямую к GigaChat API по HTTPS.
OAuth-токен получает backend и хранит только в памяти. Gateway больше не используется.

В `.env`:

```env
GIGACHAT_CREDENTIALS=ваш_Authorization_Key
GIGACHAT_SCOPE=GIGACHAT_API_PERS
GIGACHAT_MODEL=GigaChat-3-Ultra
TRAVEL_STREAM_USE_MOCKS=false
```

Ключ находится только в локальном `.env`, который исключён из Git.
Вся переданная серверу история диалога отправляется в GigaChat.
Модель должна быть доступна вашему аккаунту.

Для проверки HTTPS используется `GIGACHAT_VERIFY_SSL=true`.
В проект добавлен корневой сертификат НУЦ Минцифры из официальной инструкции:
https://developers.sber.ru/docs/ru/gigachat/certificates
В `.env` настроен `GIGACHAT_CA_BUNDLE=certs/russian_trusted_root_ca_pem.crt`.
Файл находится в `backend/certs/`: этот путь доступен и внутри контейнера.
Сертификат дополняет стандартные доверенные центры только в клиенте GigaChat.
Системное хранилище сертификатов изменять не требуется.

После изменения `.env`:

```sh
./local-compose.sh up -d --force-recreate backend
```

Для локального деморежима без обращения к модели установите
`TRAVEL_STREAM_USE_MOCKS=true` и пересоздайте backend той же командой.

Скрипт `local-compose.sh` использует отдельную конфигурацию Docker для публичных образов,
чтобы обойти ошибку системного credential helper. Глобальные настройки Docker не меняются.

Проверка backend без локальной установки Python-зависимостей:

```sh
./local-compose.sh exec -T backend pytest -q
```

### Дополнительные цены Aviasales

Нужен токен Travelpayouts Data API (https://www.travelpayouts.com/programs/100/tools/api).
Добавьте в локальный `.env` (не отправляйте токены в чат):

```env
AVIASALES_API_TOKEN=ваш_токен_travelpayouts
AVIASALES_MCP_AUTH_TOKEN=длинный_случайный_секрет
AVIASALES_MCP_URL=http://aviasales:8080/mcp
AVIASALES_MARKET=ru
```

Перезапустите с профилем: `./local-compose.sh --profile aviasales up -d --build`.
MCP-сервис доступен только в Docker-сети; секрет аутентифицирует запросы backend.
Aviasales использует кэшированные цены за одного взрослого в экономе: они отображаются отдельно от предложений Tutu и требуют проверки по ссылке. Коды городов берутся из ответа Tutu, поэтому для этого сравнения Tutu также должен ответить.
