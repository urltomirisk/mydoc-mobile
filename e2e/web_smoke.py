"""
Сквозной тест пользовательских сценариев в демо-режиме (mock) через web-сборку приложения.
Проверяет логику экранов и навигацию; нативные особенности iOS/Android НЕ проверяет.

Запуск (Chrome из Playwright, либо свой: CHROME_PATH=/usr/bin/google-chrome):  npx expo export --platform web --output-dir /tmp/export-web && python3 e2e/web_smoke.py /tmp/export-web
"""
import http.server, os, re, socketserver, sys, threading
from playwright.sync_api import sync_playwright, expect

root = sys.argv[1] if len(sys.argv) > 1 else "/tmp/export-web"

class SPA(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=root, **k)
    def do_GET(self):
        path = self.translate_path(self.path.split("?")[0])
        if not os.path.exists(path) or os.path.isdir(path):
            self.path = "/index.html"
        return super().do_GET()
    def log_message(self, *a): pass

srv = socketserver.TCPServer(("127.0.0.1", 0), SPA)
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{port}/"
results = []
page = None

def check(name, fn):
    try:
        fn(); results.append((name, True, ""))
    except Exception as e:
        results.append((name, False, str(e).splitlines()[0][:200]))
        try: page.screenshot(path=f"/tmp/fail-{len(results)}.png")
        except Exception: pass

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH") or None, args=["--no-sandbox"])
    ctx = browser.new_context(viewport={"width": 390, "height": 844})
    page = ctx.new_page()
    globals()['page'] = page
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    T = 15000

    def tap(locator):
        """Неактивные вкладки остаются смонтированными (и видимыми для Playwright) — кликаем по первому реально доступному."""
        locator.first.wait_for(timeout=T)
        for i in range(locator.count()):
            try:
                locator.nth(i).click(timeout=1500)
                return
            except Exception:
                continue
        raise AssertionError("нет кликабельного элемента")

    def login(phone, password, doctor=False):
        page.goto(URL)
        expect(page.get_by_text("Вход в приложение")).to_be_visible(timeout=T)
        if doctor: page.get_by_text("Я врач").click()
        page.get_by_label("Номер телефона (WhatsApp)").fill(phone)
        page.get_by_label("Пароль").fill(password)
        page.get_by_role("button", name="Войти", exact=True).click()

    def logout():
        tap(page.get_by_text("Профиль", exact=True))
        tap(page.get_by_role("button", name="Выйти"))
        expect(page.get_by_text("Вход в приложение")).to_be_visible(timeout=T)

    check("вход: неверный пароль показывает ошибку", lambda: (
        login("+77011234567", "wrong"), expect(page.get_by_text("Неверный номер или пароль")).to_be_visible(timeout=T)))

    def patient_flow():
        login("+77011234567", "demo1234")
        expect(page.get_by_text("Мои записи")).to_be_visible(timeout=T)
        expect(page.get_by_text("Серикбаев Ержан Маратович").first).to_be_visible(timeout=T)
    check("пациент: вход и предстоящая запись в клинике «Центр»", patient_flow)

    def clinics():
        tap(page.get_by_role("button", name="Север"))
        expect(page.get_by_text("Жумабаев Тимур Ермекович").first).to_be_visible(timeout=T)
        expect(page.get_by_text("Серикбаев Ержан Маратович")).to_have_count(0)
        tap(page.get_by_role("button", name="Центр"))
        expect(page.get_by_text("Серикбаев Ержан Маратович").first).to_be_visible(timeout=T)
    check("пациент: переключение клиник не смешивает данные", clinics)

    def book():
        page.get_by_text("Запись", exact=True).last.click()
        expect(page.get_by_text("Запись к врачу")).to_be_visible(timeout=T)
        page.get_by_role("button", name="Консультация терапевта").first.click()
        page.get_by_role("button", name=re.compile(r"^Серикбаев Ержан · ")).click()
        # первый свободный слот
        slot = page.get_by_role("button", name="09:00")
        expect(slot.first).to_be_visible(timeout=T)
        slot.first.click()
        page.get_by_role("button", name="Подтвердить запись").click()
        expect(page.get_by_text("Вы записаны")).to_be_visible(timeout=T)
        expect(page.get_by_text("ДЕМО: запись сохранена только в приложении")).to_be_visible()
    check("пациент: запись к врачу end-to-end (с пометкой ДЕМО)", book)

    def after_book():
        page.get_by_role("button", name="К моим записям").click()
        expect(page.get_by_text("Мои записи")).to_be_visible(timeout=T)
        page.get_by_role("button", name="Перенести").first.wait_for(timeout=T)
    check("пациент: новая запись видна в «Мои записи», доступен перенос", after_book)

    def nearest():
        page.get_by_text("Запись", exact=True).last.click()
        expect(page.get_by_text("Запись к врачу")).to_be_visible(timeout=T)
        page.get_by_role("button", name="Консультация кардиолога").first.click()
        expect(page.get_by_text("Ближайшее время")).to_be_visible(timeout=T)
        # чипы «Ближайшее время» подписаны относительным днём: «сегодня/завтра/через N дн.»
        chip = page.get_by_role("button", name=re.compile(r"^(сегодня|завтра|через \d+ \S+), \d\d:\d\d · "))
        expect(chip.first).to_be_visible(timeout=T)
        chip.first.click()
        page.get_by_role("button", name=re.compile(r"^Подтвердить запись")).click()
        expect(page.get_by_text("Вы записаны")).to_be_visible(timeout=T)
        page.get_by_role("button", name="К моим записям").click()
        expect(page.get_by_text("Мои записи")).to_be_visible(timeout=T)
    check("пациент: запись в один тап через «Ближайшее время»", nearest)

    def records():
        page.get_by_text("Карта", exact=True).click()
        expect(page.get_by_text("Протокол приёма терапевта").first).to_be_visible(timeout=T)
        page.get_by_text("Протокол приёма терапевта").first.click()
        expect(page.get_by_text("ОРВИ")).to_be_visible(timeout=T)
        tap(page.get_by_role("button", name="Север"))
        expect(page.get_by_text("УЗИ щитовидной железы — снимки")).to_be_visible(timeout=T)
        expect(page.get_by_text("Протокол приёма терапевта")).to_have_count(0)
    check("пациент: документы раздельно по клиникам", records)

    def doctor_flow():
        logout()
        login("+77019990012", "demo1234", doctor=True)
        expect(page.get_by_text("Расписание").first).to_be_visible(timeout=T)
        expect(page.get_by_text("Касымов Данияр Болатович").first).to_be_visible(timeout=T)
        expect(page.get_by_text("Нурланова Айгерим Ержановна").first).to_be_visible()
    check("врач: вход и расписание на сегодня", doctor_flow)

    def calendar():
        today_n = str(__import__('datetime').date.today().day)
        # сегодня выбран автоматически, у него 2 записи
        expect(page.get_by_role("button", name=f"{today_n} число, 2 записи")).to_be_visible(timeout=T)
        # дни без записей неактивны
        quiet = page.get_by_role("button", name="записей нет")
        expect(quiet.first).to_be_disabled()
        assert quiet.count() >= 20, "большинство дней месяца должны быть серыми"
        # серый день не открывает список: выбранный день остаётся прежним
        quiet.first.click(force=True)
        expect(page.get_by_text("Касымов Данияр Болатович").first).to_be_visible()
        # листание месяцев работает
        import datetime
        d = datetime.date.today().replace(day=1)
        nxt = (d.replace(day=28) + datetime.timedelta(days=4)).replace(day=1)
        names = ["Январь","Февраль","Март","Апрель","Май","Июнь","Июль","Август","Сентябрь","Октябрь","Ноябрь","Декабрь"]
        tap(page.get_by_role("button", name="Следующий месяц"))
        expect(page.get_by_text(f"{names[nxt.month-1]} {nxt.year}")).to_be_visible(timeout=T)
        tap(page.get_by_role("button", name="К текущему месяцу"))
        expect(page.get_by_role("button", name=f"{today_n} число, 2 записи")).to_be_visible(timeout=T)
    check("врач: календарь — дни с записями отмечены, пустые серые и неактивны", calendar)

    def doctor_card():
        # Данияр — второй в расписании (15:00), у каждой записи своя кнопка «Карточка пациента»
        tap(page.get_by_role("button", name="Карточка пациента").nth(1))
        expect(page.get_by_text("Карточка пациента").first).to_be_visible(timeout=T)
        expect(page.get_by_text("ИИН: 8511********")).to_be_visible(timeout=T)
        expect(page.get_by_text("История обращений")).to_be_visible()
        page.go_back(); page.wait_for_url(URL, timeout=T)
    check("врач: карточка пациента, ИИН маскирован, история обращений", doctor_card)

    def protocol():
        tap(page.get_by_role("button", name="Открыть приём / протокол"))
        page.get_by_role("button", name="Консультация кардиолога").click()
        page.get_by_role("button", name="Сохранить протокол").click()
        expect(page.get_by_text("Обязательное поле").first).to_be_visible(timeout=T)
        page.get_by_label("Жалобы *").fill("Боли в груди")
        page.get_by_role("button", name="Норма", exact=True).click()
        page.get_by_label("Заключение *").fill("Патологии не выявлено")
        page.get_by_role("button", name="Сохранить протокол").click()
        expect(page.get_by_text("Протокол сохранён", exact=True)).to_be_visible(timeout=T)
        expect(page.get_by_text("ДЕМО: протокол сохранён только в приложении")).to_be_visible()
    check("врач: протокол по шаблону — валидация, сохранение, честная пометка ДЕМО", protocol)

    def doctor_clinics():
        page.get_by_role("button", name="К расписанию").click()
        expect(page.get_by_text("Расписание").first).to_be_visible(timeout=T)
        tap(page.get_by_role("button", name="Север"))
        expect(page.get_by_text("Касымов Данияр Болатович")).to_have_count(0, timeout=T)
    check("врач: переключение клиник — пациенты «Центра» не видны в «Севере»", doctor_clinics)

    def role_switch():
        tap(page.get_by_text("Профиль", exact=True))
        tap(page.get_by_role("button", name="Перейти в кабинет пациента"))
        expect(page.get_by_text("Мои записи")).to_be_visible(timeout=T)
        tap(page.get_by_text("Профиль", exact=True))
        expect(page.get_by_role("button", name="Перейти в кабинет врача")).to_be_visible(timeout=T)
    check("пользователь с двумя ролями переключается врач → пациент", role_switch)

    def otp():
        logout()
        page.get_by_text("Я врач").click()
        page.get_by_label("Номер телефона (WhatsApp)").fill("+77019990011")
        page.get_by_role("button", name="Войти по коду из WhatsApp").click()
        page.get_by_role("button", name="Получить код").click()
        expect(page.get_by_text("ДЕМО: код в WhatsApp не отправляется")).to_be_visible(timeout=T)
        page.get_by_label("Код из WhatsApp").fill("123456")
        page.get_by_role("button", name="Войти", exact=True).click()
        expect(page.get_by_text("Расписание").first).to_be_visible(timeout=T)
    check("врач: вход по одноразовому коду", otp)

    check("в консоли браузера нет необработанных исключений", lambda: (_ for _ in ()).throw(AssertionError("; ".join(errors)[:300])) if errors else None)
    page.screenshot(path="/tmp/e2e-last.png")
    browser.close()

ok = sum(1 for _, s, _ in results if s)
for name, s, msg in results:
    print(("PASS " if s else "FAIL ") + name + ("" if s else f"\n     -> {msg}"))
print(f"\n{ok}/{len(results)} сценариев пройдено")
sys.exit(0 if ok == len(results) else 1)
