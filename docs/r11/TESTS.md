# Автоматические проверки и контрольные расчёты

[Главная](../../README.md) · [Результаты на Альт](RESULTS.md) · [Что дальше](ROADMAP.md)

Сначала приведены результаты запусков, затем точные примеры для повторения и список определений тестов. [Перейти к коду](CODE.md).

## АвтоГраф · 23 декабря

[Новый прогон](AUTOGRAF_RETEST.md) · [Измерения и наблюдения](qa/autograf-retest.json) · [Исходный протокол 22 декабря](AUTOGRAF_RUN.md)

Из корня репозитория запустите `node docs/r11/qa/autograf-check.cjs`. В [скрипте](qa/autograf-check.cjs) теперь 20 проверок, включая 7 108 примеров отпуска. Все 20 прошли. На исходной версии из 12 проверок прошли 7. Серверные проверки из [r11_ag_test.go](../../port/controller/r11_ag_test.go) запускаются в `port/controller` командой `go test -count=1 -run '^TestAG' ./...`. Проверяются восстановление факта, конфликты, отказ при записи резервной копии и отмена всего набора при ошибке.

## Сборки в GitHub Actions

| Событие | Код JavaScript | Go и Linux | GTK и WebKit |
| --- | --- | --- | --- |
| PR № 48 | [Успешно · 47090366210](https://github.com/filimonovvanya060797-png/LaborControl-Linux/actions/runs/47090366210) | [Успешно · 47090366260](https://github.com/filimonovvanya060797-png/LaborControl-Linux/actions/runs/47090366260) | [Успешно · 47090366208](https://github.com/filimonovvanya060797-png/LaborControl-Linux/actions/runs/47090366208) |
| Обновление ветки | [Успешно · 47090358300](https://github.com/filimonovvanya060797-png/LaborControl-Linux/actions/runs/47090358300) | [Успешно · 47090358247](https://github.com/filimonovvanya060797-png/LaborControl-Linux/actions/runs/47090358247) | [Успешно · 47090358317](https://github.com/filimonovvanya060797-png/LaborControl-Linux/actions/runs/47090358317) |

Все шесть запусков завершились успешно на коде [`b5979bd`](https://github.com/filimonovvanya060797-png/LaborControl-Linux/commit/b5979bd069b75002aae96963fb7729d4a4cf30a0). Это три набора проверок для двух событий GitHub. В них входят тесты Go, проверка параллельного исполнения, сборка и запуск контроллера Linux, код интерфейса, GTK и WebKitGTK. Запуски проходили на инфраструктуре GitHub. [Ручные результаты на Альт](RESULTS.md) ведутся отдельно. В момент сверки архивы этих запусков в Actions уже не были доступны.

## Локальная проверка 22 декабря

Три штатных сценария Node.js повторно прошли на исходниках проверяемой версии. Команды выполняются из корня этой ветки.

```sh
node port/controller/tests/r11_file_picker_smoke.cjs
node port/controller/tests/r11_gender_calendar_decimal_smoke.cjs
node port/controller/tests/r11_ui_smoke.cjs
```

Проверены выбор файла, расчёты, редактор и формирование экранов на тестовых данных. Сравнение поиска на 164 250 строках показало одинаковые результаты. Для повторения серверных тестов с Go 1.23 и настольной сборки используйте настройки [контроллера](../../.github/workflows/linux-controller.yml) и [оболочки](../../.github/workflows/linux-r11-desktop.yml). Локально этот прогон Go и GTK не выполнялся.

## Контрольные примеры на синтетических данных

Во всех строках с пометкой JS выполнялась встроенная логика клиента. Сетевые ответы при необходимости имитировались. Эти строки не подтверждают реальную запись и перезапуск на Альт Linux.

| Основание | Условия | Наблюдение |
| --- | --- | --- |
| JS · 2026 | 5/2, полные 40, 36, 35 и 24 часа в неделю | 1 972, 1 774,4, 1 725 и 1 181,6 часа соответственно. |
| JS · Сургут | Первые ДП 07.01 и 29.01, смена 10 часов | У 7 и 7. по 14 ДП. Планы 1 830 и 1 680 ч. |
| JS · Сургут | Первые ДП 16.01 и 13.02, смена 10 часов | У 16 и 16. по 13 ДП. Планы 1 750 и 1 770 ч. |
| JS · AG-07 | Тюмень 16, 04.02–04.05, смена 11 ч, неделя 40 ч | 90 дней, план 396, норма 487. |
| JS · AG-08 | Перевод с 01.12, вахта → вахта, Сургут 16, 11 ч, 40 ч | 31 дата, 143 ч плана, 176 ч нормы, ДП 18.12. |
| JS · AG-08 | Перевод с 01.12, 5/2 → вахта, Сургут 7, 10 ч, 36 ч | 31 дата, 270 ч плана, 158,4 ч нормы, ДП 03.12 и 31.12. |
| JS · AG-08 | Перевод с 01.12 на пятидневку 36 ч из обоих режимов | По 158,4 ч плана и нормы. Факт на 10.12 блокирует предпросмотр перевода. |
| JS · AG-11 | Отпуск 03–06.11, 36 ч, ввод двух дат | Предпросмотр, текст запроса и список дают 23 ч. Годовой вычет 20,6 ч. |
| JS · AG-11 | Открыта карточка 36 ч, импортируется 40 ч, начало 03.11 и 3 дня | Предпросмотр и текст дают 20,6 ч. Список и годовой вычет 23 ч. |
| JS · AG-11 | В одном файле 03–06 и 05–10.11 одной карточки | Пересекающиеся строки готовы к записи. Точный дубль отмечен. |
| JS · AG-13 | Индивидуальные рейсы 07.01 и 29.01 на карточке Сургут 7 | Расчёт сообщает, что нет привязанного цикла. Общие полёты без индивидуальных работают. |
| JS · AG-14 | 03.11.2026, ручное значение 0 ч | Тестовый ответ об успехе. При повторном чтении встроенный календарь вернул 7 ч. |
| JS · AG-15 | 31.12.2026 рабочая фаза, 10 ч, Сургут 7. с рейсом 07.01.2027 | На 01–06.01 по 11 часов. Если добавить ещё один цикл с рейсом 02.01, 11 часов остаётся только 01.01. |
| JS · AG-19 | РВД-1 на дате с планом 10 ч, фактом 3 ч и отгулом на другой день | Запрос РВД, запрос установки В, запрос примечания. При отказе второго шага третьего запроса нет. |
| JS · Табель | 0, 1, 450 блоков в четырёх разделах | Сформирована разметка всех двенадцати комбинаций. |
| По коду | Отдельные карточки 00123 и 123 | Сотрудники допускают различие. Поиск в Табеле сводит оба варианта к 123. |
| Модель размера | 450 сотрудников, год и по одному снимку дней на каждого | 36,6 МиБ для плана и 79,5 МиБ со снимками. Лимит 64 МиБ на одну базу. |

## Тесты и замеры Go

112 функций Test и два микротеста Benchmark в port/controller. Запуски GitHub Actions успешны на b5979bd. Ниже перечислены определения в коде. Наличие теста не означает ручной приёмки на АЛЬТ.

| Функция | Место в исходниках |
| --- | --- |
| TestLinuxCoreName | [platform_linux_test.go · 14](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/platform_linux_test.go#L14) |
| TestLinuxEnvironmentIsUntouched | [platform_linux_test.go · 17](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/platform_linux_test.go#L17) |
| TestLinuxDataDirXDG | [platform_linux_test.go · 22](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/platform_linux_test.go#L22) |
| TestLinuxDataDirFallback | [platform_linux_test.go · 28](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/platform_linux_test.go#L28) |
| TestFindCoreURLUsesOnlyOwnListeningSocket | [platform_linux_test.go · 34](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/platform_linux_test.go#L34) |
| TestLinuxStandaloneMode | [platform_linux_test.go · 43](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/platform_linux_test.go#L43) |
| TestR11OriginalFrontendHasNoUnmappedAPIEndpoints | [r11_api_contract_test.go · 15](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_api_contract_test.go#L15) |
| TestR11DeepAuditAtomicWriteNeverDeletesExistingDirectory | [r11_atomic_file_safety_test.go · 10](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_atomic_file_safety_test.go#L10) |
| TestR11DeepAuditDatabaseAndBackupArePrivate | [r11_atomic_file_safety_test.go · 22](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_atomic_file_safety_test.go#L22) |
| TestR11CoreEmployeeAndDayCRUDPreservesFactOnQuickSave | [r11_core_test.go · 40](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L40) |
| TestR11CoreDuplicateEmployeeRejectedWithoutChangingState | [r11_core_test.go · 75](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L75) |
| TestR11CoreEventsNotesColorsAndRevisionSnapshots | [r11_core_test.go · 87](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L87) |
| TestR11CoreFlightCycleAndCalendarDraft | [r11_core_test.go · 124](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L124) |
| TestR11CoreSaveCreatesBackupAfterFirstWrite | [r11_core_test.go · 141](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L141) |
| TestR11CoreScheduleChangeUpdatesEmployeeAndHistory | [r11_core_test.go · 158](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L158) |
| TestR11CoreVersionRestoreAndCSVFactImport | [r11_core_test.go · 174](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L174) |
| TestR11FullUIIncludesOriginalModulesAndLocalImport | [r11_core_test.go · 211](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L211) |
| TestR11TerminationStopsPlanWritesButKeepsPastDays | [r11_core_test.go · 224](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L224) |
| TestR11SchedulePairAtomicCreateAndIdempotentConflict | [r11_core_test.go · 273](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L273) |
| TestR11SchedulePairCompleteExistingHalfAndRejectConflict | [r11_core_test.go · 306](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L306) |
| TestR11SchedulePairRejectConflictingExistingPartnerWithoutWrites | [r11_core_test.go · 328](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L328) |
| TestR11SchedulePairDifferentNumberedNames | [r11_core_test.go · 347](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L347) |
| TestR11SchedulePairLinkTwoExistingNumberedTypes | [r11_core_test.go · 366](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L366) |
| TestR11SchedulePairRejectUnsafeExistingPartnerChanges | [r11_core_test.go · 389](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L389) |
| TestR11SchedulePairRejectWrongPhaseForExistingNumberedPartner | [r11_core_test.go · 411](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L411) |
| TestR11IndependentSurgutCyclesAtomicSave | [r11_core_test.go · 445](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L445) |
| TestR11CycleAdoptPreservesExistingLegacyDatesWithoutRebuilding | [r11_core_test.go · 485](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L485) |
| TestR11CycleFlightCorrectionKeepsOtherFlightsAndPlans | [r11_core_test.go · 513](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L513) |
| TestR11FlightRestoreClearsActiveMoveWithoutAffectingOtherCycle | [r11_core_test.go · 574](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L574) |
| TestR11TwoCyclesMayContainSameCalendarDateWithoutOverwrite | [r11_core_test.go · 616](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L616) |
| TestR11CyclePairDefaultsToStandardDotConvention | [r11_core_test.go · 627](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_core_test.go#L627) |
| TestR11CSVImportRejectsBadHoursWithoutPartialWrite | [r11_data_safety_test.go · 30](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_data_safety_test.go#L30) |
| TestR11CSVImportParsesCommaDecimalHours | [r11_data_safety_test.go · 45](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_data_safety_test.go#L45) |
| TestR11VersionRestoreRejectsInvalidSnapshotsWithoutWrite | [r11_data_safety_test.go · 58](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_data_safety_test.go#L58) |
| TestR11VersionRestoreKeepsOtherEmployeeAndYear | [r11_data_safety_test.go · 103](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_data_safety_test.go#L103) |
| TestR11DeepAuditDaySaveRejectsBadTypesAndHoursWithoutWriting | [r11_deep_integrity_test.go · 30](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_deep_integrity_test.go#L30) |
| TestR11DeepAuditUnknownEmployeeIDMustNotCreateDuplicate | [r11_deep_integrity_test.go · 59](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_deep_integrity_test.go#L59) |
| TestR11DeepAuditRejectsInvalidEmployeeAndCalendarPayloads | [r11_deep_integrity_test.go · 66](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_deep_integrity_test.go#L66) |
| TestR11DeepAuditRejectsArchivedRevisionIDCollisionsAndDuplicateDays | [r11_deep_integrity_test.go · 87](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_deep_integrity_test.go#L87) |
| TestR11DeepAuditIndividualFlightCannotOverwriteDifferentDriver | [r11_deep_integrity_test.go · 138](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_deep_integrity_test.go#L138) |
| TestR11DeepAuditCalendarImportRejectsMalformedRowsWithoutWriting | [r11_deep_integrity_test.go · 151](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_deep_integrity_test.go#L151) |
| TestR11DeepAuditCSVEventImportIsIdempotent | [r11_deep_integrity_test.go · 166](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_deep_integrity_test.go#L166) |
| TestR11DesktopModeHealthIncludesInstanceMarker | [r11_desktop_mode_test.go · 10](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_desktop_mode_test.go#L10) |
| TestR11BrowserModeHealthDoesNotExposeDesktopMarker | [r11_desktop_mode_test.go · 27](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_desktop_mode_test.go#L27) |
| TestEmbeddedTab2SameOriginInR11Desktop | [r11_embedded_tab2_test.go · 10](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_embedded_tab2_test.go#L10) |
| TestR11EmployeeBatchIsAtomicOnInvalidRow | [r11_employee_batch_test.go · 19](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_employee_batch_test.go#L19) |
| TestR11EmployeeBatchCreatesAndUpdatesTogether | [r11_employee_batch_test.go · 35](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_employee_batch_test.go#L35) |
| TestR11EmployeeBatchRejectsDuplicateTabsAndIDs | [r11_employee_batch_test.go · 55](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_employee_batch_test.go#L55) |
| TestR11EmployeeSaveValidatesMergedRecord | [r11_employee_batch_test.go · 79](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_employee_batch_test.go#L79) |
| TestR11EmployeeBatchAccepts450Drivers | [r11_employee_batch_test.go · 94](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_employee_batch_test.go#L94) |
| TestIllustratedEmployeeGuideIsEmbeddedAndOffline | [r11_employee_help_test.go · 11](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_employee_help_test.go#L11) |
| TestEmployeeGuideLocalRouteGETOnly | [r11_employee_help_test.go · 27](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_employee_help_test.go#L27) |
| TestR11IllustratedHelpEntryPoint | [r11_employee_help_test.go · 46](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_employee_help_test.go#L46) |
| TestR11GenderImportDefaultsAndPreservation | [r11_gender_decimal_test.go · 12](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_gender_decimal_test.go#L12) |
| TestR11FractionalDayHoursPersist | [r11_gender_decimal_test.go · 37](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_gender_decimal_test.go#L37) |
| TestR11FiveDayAtomicSaveAndModePreservation | [r11_gender_decimal_test.go · 62](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_gender_decimal_test.go#L62) |
| TestR11FiveDayNorms | [r11_gender_decimal_test.go · 105](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_gender_decimal_test.go#L105) |
| TestR11FiveDayOfficial2026CalendarTotals | [r11_gender_decimal_test.go · 111](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_gender_decimal_test.go#L111) |
| TestR11GridAtomicEditUndoAndStaleProtection | [r11_gender_decimal_test.go · 127](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_gender_decimal_test.go#L127) |
| TestR11ShiftBatchPreservesHistoryAndRejectsInvalidTail | [r11_gender_decimal_test.go · 162](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_gender_decimal_test.go#L162) |
| TestR11ProbationMainAtomicTransition | [r11_gender_decimal_test.go · 200](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_gender_decimal_test.go#L200) |
| TestR11PermanentTransferAtomicPreservesOldPlanAndFact | [r11_gender_decimal_test.go · 237](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_gender_decimal_test.go#L237) |
| TestR11ShiftSourceGuardRejectsChangedFlightAndIgnoresOtherPoint | [r11_gender_decimal_test.go · 266](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_gender_decimal_test.go#L266) |
| TestR11DeepAuditLocalHTTPDoesNotExposePrivateStateToOtherOrigins | [r11_http_security_test.go · 9](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_http_security_test.go#L9) |
| TestR11DeepAuditRejectsCrossOriginPreflight | [r11_http_security_test.go · 53](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_http_security_test.go#L53) |
| TestR11EmployeeWeekAndShiftPersistAndProtectHireDate | [r11_individual_hours_test.go · 10](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_individual_hours_test.go#L10) |
| TestR11EmployeeRejectInvalidWeekOrShiftWithoutMutatingData | [r11_individual_hours_test.go · 49](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_individual_hours_test.go#L49) |
| TestCollectionPointTemplateXLSXRoundTrip | [r11_point_template_test.go · 12](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_point_template_test.go#L12) |
| TestCollectionPointTemplateNoFormulaExecution | [r11_point_template_test.go · 35](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_point_template_test.go#L35) |
| TestUnifiedEmployeeExportFiltersAndBlankStyle | [r11_point_template_test.go · 44](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_point_template_test.go#L44) |
| TestPortableBackupRoundTripAndIsolation | [r11_portable_backup_test.go · 14](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_portable_backup_test.go#L14) |
| TestPortableBackupMissingStoreAndBadJSON | [r11_portable_backup_test.go · 69](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_portable_backup_test.go#L69) |
| TestR11OfficialRevisionActivationRestoresFourCollectionsAndKeepsOtherEmployee | [r11_revision_restore_test.go · 26](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_revision_restore_test.go#L26) |
| TestR11OfficialRevisionActivationRejectsIncompleteSnapshotWithoutWrite | [r11_revision_restore_test.go · 88](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_revision_restore_test.go#L88) |
| TestR11RussianFilePickersKeepOriginalInputContracts | [r11_russian_ui_test.go · 9](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_russian_ui_test.go#L9) |
| TestR11GTKNativeDialogsAreRussian | [r11_russian_ui_test.go · 47](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_russian_ui_test.go#L47) |
| TestR11StateRoundTripPreservesSchemaAndUnknownFields | [r11_schema_test.go · 39](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_schema_test.go#L39) |
| TestR11StateRejectsInvalidIntegerFieldType | [r11_schema_test.go · 93](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_schema_test.go#L93) |
| TestR11StageRejectsInvalidDatesAndHoursWithoutOverwritingPreparedPackage | [r11_stage_validation_test.go · 12](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_stage_validation_test.go#L12) |
| TestR11StageAcceptsLegacyDecimalComma | [r11_stage_validation_test.go · 39](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_stage_validation_test.go#L39) |
| TestR11ApplyDaysRejectsInvalidPreparedDataBeforeBackupOrWrite | [r11_stage_validation_test.go · 50](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_stage_validation_test.go#L50) |
| TestR11StateGetReturnsEmptyCompatibleEnvelope | [r11_state_test.go · 27](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_state_test.go#L27) |
| TestDecodeR11ImportAcceptsWindowsEnvelope | [r11_state_test.go · 60](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_state_test.go#L60) |
| TestR11ImportStateStoresDataAndReturnsCounts | [r11_state_test.go · 80](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_state_test.go#L80) |
| TestR11UpdateDaysPreservesFactAndUnknownFields | [r11_state_test.go · 114](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_state_test.go#L114) |
| TestR11UpdateDaysCreatesRecordAndJournal | [r11_state_test.go · 179](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_state_test.go#L179) |
| TestR11UpdateDaysRejectsUnknownEmployeeWithoutWriting | [r11_state_test.go · 215](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_state_test.go#L215) |
| TestDecodeR11ImportRejectsMissingSchemaFields | [r11_state_test.go · 242](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_state_test.go#L242) |
| TestR11UpdateDaysHandles450EmployeesAndMonthlyGrid | [r11_state_test.go · 249](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_state_test.go#L249) |
| TestEmbeddedTab2ReadsR11PlanFromSameDatabase | [r11_tab2_plan_integration_test.go · 12](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_tab2_plan_integration_test.go#L12) |
| TestEmployeeDateAndProbationValidation | [r11_ux_regression_test.go · 9](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_ux_regression_test.go#L9) |
| TestR11UIIncludesReadableGraphNotesAndLocalConfirm | [r11_ux_regression_test.go · 34](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_ux_regression_test.go#L34) |
| TestEmployeeUIUsesSafeEditAndAtomicImports | [r11_ux_regression_test.go · 54](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_ux_regression_test.go#L54) |
| TestEmployeeImportPreviewExplainsRowsAndFileCheck | [r11_ux_regression_test.go · 78](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_ux_regression_test.go#L78) |
| TestR11V9TrainingFixture | [r11_v9_training_test.go · 13](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_v9_training_test.go#L13) |
| TestR11ReadXLSXAndExcelDateSerial | [r11_xlsx_test.go · 28](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_xlsx_test.go#L28) |
| TestR11ReadCSVSupportsSemicolonAndBOM | [r11_xlsx_test.go · 37](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_xlsx_test.go#L37) |
| TestR11FlightImportPreviewAndConfirm | [r11_xlsx_test.go · 44](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_xlsx_test.go#L44) |
| TestR11EmployeeFlightImportAndDelete | [r11_xlsx_test.go · 84](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/r11_xlsx_test.go#L84) |
| TestR9Identity | [startup_r9_test.go · 11](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/startup_r9_test.go#L11) |
| TestCoreEnvironmentPrependsProgramDir | [startup_r9_test.go · 23](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/startup_r9_test.go#L23) |
| TestBuildPlanFactAndChecks | [tab2_integration_test.go · 19](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/tab2_integration_test.go#L19) |
| TestExpectedPlanHoursLikePlanFact | [tab2_logic_test.go · 11](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/tab2_logic_test.go#L11) |
| TestPlanFactDiscrepancy | [tab2_logic_test.go · 23](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/tab2_logic_test.go#L23) |
| TestSAPRVDMapping | [tab2_logic_test.go · 34](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/tab2_logic_test.go#L34) |
| TestPaletteStatKey | [tab2_logic_test.go · 46](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/tab2_logic_test.go#L46) |
| TestShiftFromClockMatchesTimesheetMacro | [tab2_logic_test.go · 63](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/tab2_logic_test.go#L63) |
| TestPlanFactShiftChecks | [tab2_logic_test.go · 72](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/tab2_logic_test.go#L72) |
| TestParseSZRVDFixedColumns | [tab2_logic_test.go · 87](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/tab2_logic_test.go#L87) |
| TestRVDCheckCoreStatuses | [tab2_logic_test.go · 107](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/tab2_logic_test.go#L107) |
| TestTab2PeriodIndexPreservesLastRow | [tab2_logic_test.go · 144](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/tab2_logic_test.go#L144) |
| TestTab2ActiveRVDIndexMatchesLinearReference | [tab2_logic_test.go · 164](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/tab2_logic_test.go#L164) |
| BenchmarkTab2MonthlyIndex | [tab2_logic_test.go · 187](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/tab2_logic_test.go#L187) |
| BenchmarkTab2ActiveRVD | [tab2_logic_test.go · 217](https://github.com/filimonovvanya060797-png/LaborControl-Linux/blob/b5979bd069b75002aae96963fb7729d4a4cf30a0/port/controller/tab2_logic_test.go#L217) |
