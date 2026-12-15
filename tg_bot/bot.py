import asyncio
import hashlib
import json
import logging
import os
import sqlite3
import time
import uuid
from pathlib import Path
from typing import Dict, List, Optional

import httpx

from aiogram import Bot, Dispatcher, F, Router
from aiogram.filters import CommandStart
from aiogram.fsm.context import FSMContext
from aiogram.fsm.state import State, StatesGroup
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import (
    CallbackQuery,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    KeyboardButton,
    Message,
    ReplyKeyboardMarkup,
)
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

BOT_TOKEN = os.getenv("BOT_TOKEN", "").strip()
ADMIN_USERNAMES = {"jesplo", "sizhqa"}

STATE_FILE = BASE_DIR / "bot_state.json"
OBHOD_API_URL = os.getenv("OBHOD_API_URL", "http://127.0.0.1:8765").rstrip("/")
OBHOD_DB_PATH = BASE_DIR.parent / "backend" / "data" / "hq_work.db"

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("tg_sub_bot")


async def sync_approved_tg_user(tg_username: str, order_id: str = "", approved_by: str = "") -> None:
    uname = (tg_username or "").strip().lstrip("@").lower()
    if not uname:
        return
    # 1. Write directly to OBHOD SPACE SQLite database so it works even if desktop app is closed
    try:
        OBHOD_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(OBHOD_DB_PATH))
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS approved_tg_users (
                tg_username TEXT PRIMARY KEY,
                order_id TEXT DEFAULT '',
                approved_by TEXT DEFAULT '',
                approved_at REAL NOT NULL
            )
            """
        )
        conn.execute(
            """
            INSERT OR REPLACE INTO approved_tg_users (tg_username, order_id, approved_by, approved_at)
            VALUES (?, ?, ?, ?)
            """,
            (uname, order_id, approved_by, time.time()),
        )
        conn.commit()
        conn.close()
        logger.info("Saved @%s into OBHOD SPACE SQLite DB", uname)
    except Exception as exc:
        logger.warning("SQLite sync failed for @%s: %s", uname, exc)

    # 2. Also notify running FastAPI backend if online
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            await client.post(
                f"{OBHOD_API_URL}/api/auth/approve-tg",
                json={"tg_username": uname, "order_id": order_id, "approved_by": approved_by},
            )
    except Exception:
        pass


class OrderFlow(StatesGroup):
    waiting_receipt = State()
    waiting_tg_username = State()
    waiting_new_password = State()


def _load_store() -> Dict:
    if STATE_FILE.exists():
        try:
            return json.loads(STATE_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"admins": {}, "orders": {}}


def _save_store(store: Dict) -> None:
    STATE_FILE.write_text(json.dumps(store, ensure_ascii=False, indent=2), encoding="utf-8")


store = _load_store()

# Optional fallback: comma-separated numeric chat_ids in ADMIN_CHAT_IDS env
for raw_id in os.getenv("ADMIN_CHAT_IDS", "").split(","):
    clean = raw_id.strip()
    if clean.lstrip("-").isdigit():
        store["admins"][f"id:{clean}"] = int(clean)
_save_store(store)


def register_admin_if_matched(user) -> None:
    if not user or not user.username:
        return
    uname = user.username.lstrip("@").lower()
    users_map = store.setdefault("users", {})
    if users_map.get(uname) != user.id:
        users_map[uname] = user.id
        _save_store(store)
        try:
            OBHOD_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
            conn = sqlite3.connect(str(OBHOD_DB_PATH))
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS tg_chat_links (
                    tg_username TEXT PRIMARY KEY,
                    chat_id INTEGER NOT NULL,
                    updated_at REAL NOT NULL
                )
                """
            )
            conn.execute(
                "INSERT OR REPLACE INTO tg_chat_links (tg_username, chat_id, updated_at) VALUES (?, ?, ?)",
                (uname, user.id, time.time()),
            )
            conn.commit()
            conn.close()
        except Exception:
            pass
    if uname in ADMIN_USERNAMES:
        if store["admins"].get(uname) != user.id:
            store["admins"][uname] = user.id
            _save_store(store)
            logger.info("Registered admin @%s -> chat_id=%s", uname, user.id)


def get_admin_chat_ids() -> List[int]:
    ids: List[int] = []
    for k, v in store.get("admins", {}).items():
        if isinstance(v, int) and v not in ids:
            ids.append(v)
    return ids


def main_keyboard() -> ReplyKeyboardMarkup:
    return ReplyKeyboardMarkup(
        keyboard=[
            [KeyboardButton(text="🛒 Купить"), KeyboardButton(text="💎 Получить подписку")],
        ],
        resize_keyboard=True,
    )


def buy_info_text() -> str:
    return (
        "✨ <b>OBHOD SPACE</b> — это единое пространственное десктопное рабочее пространство "
        "для фрилансеров, контент-мейкеров и траферов от <b>OBHOD STUDIO</b>.\n\n"
        "🚀 <b>Что входит в подписку:</b>\n"
        "• Бесконечный нодовый холст для организации всех инструментов в одном окне.\n"
        "• Радар заказов (KZ, RU, BY, Global) с фильтрами и быстрым откликом.\n"
        "• Встроенный AI Workspace (Gemini, GPT-4o, DeepSeek, Claude) без API-ключей.\n"
        "• Аналитика рынка Telegram NFT Подарков, Media Downloader и iOS Lyric Studio.\n"
        "• Автоматические обновления и фоновая телеметрия продуктивности.\n\n"
        "💳 Чтобы перейти к оформлению подписки, нажмите кнопку <b>«Совершить оплату»</b> ниже."
    )


def buy_keyboard() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text="💳 Совершить оплату", callback_data="buy:pay")],
            [InlineKeyboardButton(text="◀️ Назад", callback_data="nav:main")],
        ]
    )


def payment_info_keyboard() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text="◀️ Назад", callback_data="nav:buy")],
        ]
    )


def back_to_main_keyboard() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text="◀️ Назад", callback_data="nav:main")],
        ]
    )


def admin_review_keyboard(order_id: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(text="✅ Одобрить", callback_data=f"approve:{order_id}"),
                InlineKeyboardButton(text="❌ Отклонить", callback_data=f"reject:{order_id}"),
            ]
        ]
    )


router = Router()


@router.message(CommandStart())
async def cmd_start(message: Message, state: FSMContext) -> None:
    register_admin_if_matched(message.from_user)
    await state.clear()
    await message.answer(
        "👋 Добро пожаловать в <b>OBHOD PAY</b>!\n\n"
        "💳 <b>OBHOD PAY</b> — мини-приложение для быстрого оформления, оплаты и управления подпиской.\n"
        "🪐 <b>OBHOD SPACE</b> — рабочее пространство с нодовым холстом, радаром заказов, AI и аналитикой.\n\n"
        "Выберите нужный раздел на клавиатуре ниже, чтобы узнать подробнее или подтвердить оплату:",
        parse_mode="HTML",
        reply_markup=main_keyboard(),
    )


@router.message(F.text.casefold().in_({"🛒 купить", "купить", "1. купить", "1 купить"}))
async def handle_buy(message: Message, state: FSMContext) -> None:
    register_admin_if_matched(message.from_user)
    await state.clear()
    await message.answer(
        buy_info_text(),
        parse_mode="HTML",
        reply_markup=buy_keyboard(),
    )


@router.callback_query(F.data == "buy:pay")
async def handle_buy_pay(callback: CallbackQuery) -> None:
    register_admin_if_matched(callback.from_user)
    text = (
        "💳 <b>Информация об оплате</b>\n\n"
        "Информация об оплате.\n\n"
        "После совершения перевода вернитесь в главное меню и нажмите "
        "<b>«💎 Получить подписку»</b>, чтобы прикрепить PDF-чек на проверку."
    )
    try:
        await callback.message.edit_text(
            text,
            parse_mode="HTML",
            reply_markup=payment_info_keyboard(),
        )
    except Exception:
        await callback.message.answer(
            text,
            parse_mode="HTML",
            reply_markup=payment_info_keyboard(),
        )
    await callback.answer()


@router.callback_query(F.data == "nav:buy")
async def handle_nav_buy(callback: CallbackQuery) -> None:
    register_admin_if_matched(callback.from_user)
    try:
        await callback.message.edit_text(
            buy_info_text(),
            parse_mode="HTML",
            reply_markup=buy_keyboard(),
        )
    except Exception:
        await callback.message.answer(
            buy_info_text(),
            parse_mode="HTML",
            reply_markup=buy_keyboard(),
        )
    await callback.answer()


@router.callback_query(F.data == "nav:main")
async def handle_nav_main(callback: CallbackQuery, state: FSMContext) -> None:
    register_admin_if_matched(callback.from_user)
    await state.clear()
    try:
        await callback.message.edit_reply_markup(reply_markup=None)
    except Exception:
        pass
    await callback.message.answer(
        "🏠 Вы вернулись в главное меню. Выберите действие на клавиатуре ниже:",
        reply_markup=main_keyboard(),
    )
    await callback.answer()


@router.message(
    F.text.casefold().in_({"💎 получить подписку", "получить подписку", "2. получить подписку", "2 получить подписку"})
)
async def handle_get_subscription(message: Message, state: FSMContext) -> None:
    register_admin_if_matched(message.from_user)
    await state.set_state(OrderFlow.waiting_receipt)
    await message.answer(
        "📄 Пожалуйста, предъявите банковский чек об оплате товара <b>строго в формате PDF-файла</b> (документ <code>.pdf</code>).\n\n"
        "⚠️ Фотографии, скриншоты и текстовые сообщения не принимаются.\n\n"
        "Если передумали, нажмите кнопку «◀️ Назад» ниже.",
        parse_mode="HTML",
        reply_markup=back_to_main_keyboard(),
    )


@router.message(OrderFlow.waiting_receipt)
async def handle_receipt(message: Message, state: FSMContext, bot: Bot) -> None:
    register_admin_if_matched(message.from_user)
    if not message.from_user:
        return

    doc = message.document
    is_pdf = bool(
        doc
        and (
            (doc.mime_type or "").strip().lower() == "application/pdf"
            or (doc.file_name or "").strip().lower().endswith(".pdf")
        )
    )
    if not is_pdf:
        await message.answer(
            "⚠️ <b>Формат не поддерживается.</b>\n\n"
            "Чек об оплате принимается <b>только в виде PDF-документа</b> (<code>.pdf</code>).\n"
            "Фотографии и текстовые сообщения не принимаются — пожалуйста, отправьте чек файлом PDF.",
            parse_mode="HTML",
            reply_markup=back_to_main_keyboard(),
        )
        return

    admin_ids = get_admin_chat_ids()
    if not admin_ids:
        await message.answer(
            "⏳ Администраторы (@jesplo, @sizhqa) ещё не запустили бота (/start). Пожалуйста, попробуйте чуть позже."
        )
        return

    order_id = uuid.uuid4().hex[:10]
    buyer_id = message.from_user.id
    buyer_uname = f"@{message.from_user.username}" if message.from_user.username else "без @username"
    buyer_name = message.from_user.full_name or "Покупатель"

    store["orders"][order_id] = {
        "buyer_id": buyer_id,
        "buyer_chat_id": message.chat.id,
        "buyer_username": buyer_uname,
        "buyer_name": buyer_name,
        "status": "pending",
        "admin_messages": [],
    }

    caption = (
        f"🧾 Новый PDF-чек на проверку (#{order_id})\n"
        f"Покупатель: {buyer_name} ({buyer_uname}, ID: {buyer_id})"
    )

    sent_refs = []
    for admin_id in admin_ids:
        try:
            sent = await bot.send_document(
                chat_id=admin_id,
                document=doc.file_id,
                caption=caption,
                reply_markup=admin_review_keyboard(order_id),
            )
            sent_refs.append({"chat_id": admin_id, "message_id": sent.message_id})
        except Exception as exc:
            logger.warning("Failed to forward receipt to admin %s: %s", admin_id, exc)

    store["orders"][order_id]["admin_messages"] = sent_refs
    _save_store(store)

    await state.clear()
    await message.answer(
        "⏳ Чек успешно отправлен администраторам на проверку. Пожалуйста, ожидайте ответа.",
        reply_markup=main_keyboard(),
    )


@router.callback_query(F.data.startswith("approve:"))
async def handle_approve(callback: CallbackQuery, bot: Bot, state: FSMContext) -> None:
    register_admin_if_matched(callback.from_user)
    order_id = (callback.data or "").split(":", 1)[1]
    order = store["orders"].get(order_id)
    if not order:
        await callback.answer("Заявка не найдена", show_alert=True)
        return
    if order["status"] != "pending":
        await callback.answer(f"Уже обработано ({order['status']})", show_alert=True)
        return

    order["status"] = "approved"
    _save_store(store)

    admin_tag = f"@{callback.from_user.username}" if callback.from_user and callback.from_user.username else "админом"
    order["approved_by"] = admin_tag
    _save_store(store)
    for ref in order.get("admin_messages", []):
        try:
            await bot.edit_message_reply_markup(
                chat_id=ref["chat_id"],
                message_id=ref["message_id"],
                reply_markup=None,
            )
            await bot.send_message(
                chat_id=ref["chat_id"],
                text=f"✅ Заявка #{order_id} одобрена ({admin_tag}). Ожидаем @username покупателя.",
            )
        except Exception:
            pass

    # Put buyer into waiting_tg_username state
    buyer_key = StorageKey(
        bot_id=bot.id,
        chat_id=order["buyer_chat_id"],
        user_id=order["buyer_id"],
    )
    buyer_ctx = FSMContext(storage=state.storage, key=buyer_key)
    await buyer_ctx.set_state(OrderFlow.waiting_tg_username)
    await buyer_ctx.update_data(order_id=order_id)

    buyer_uname = order.get("buyer_username", "")
    has_uname = buyer_uname.startswith("@")
    confirm_kb = (
        InlineKeyboardMarkup(
            inline_keyboard=[
                [
                    InlineKeyboardButton(
                        text=f"✅ Подтвердить ({buyer_uname})",
                        callback_data=f"confirm_user:{order_id}",
                    )
                ]
            ]
        )
        if has_uname
        else None
    )

    await bot.send_message(
        chat_id=order["buyer_chat_id"],
        text=(
            f"🎉 Оплата одобрена! Подтвердите, пожалуйста, на какой юзернейм Telegram будет оформлена подписка "
            f"(нажмите кнопку ниже или отправьте другой @username):"
            if has_uname
            else "🎉 Оплата одобрена! Подтвердите, пожалуйста, на какой юзернейм Telegram будет оформлена подписка — отправьте ваш @username:"
        ),
        reply_markup=confirm_kb,
    )
    await callback.answer("Заявка одобрена ✅")


@router.callback_query(F.data.startswith("confirm_user:"))
async def handle_confirm_existing_username(
    callback: CallbackQuery, bot: Bot, state: FSMContext
) -> None:
    register_admin_if_matched(callback.from_user)
    order_id = (callback.data or "").split(":", 1)[1]
    order = store["orders"].get(order_id)
    if not order:
        await callback.answer("Заявка не найдена", show_alert=True)
        return

    tg_username = order.get("buyer_username", "")
    buyer_id = order.get("buyer_id", 0)

    await sync_approved_tg_user(tg_username, order_id, order.get("approved_by", ""))

    for admin_id in get_admin_chat_ids():
        try:
            await bot.send_message(
                chat_id=admin_id,
                text=(
                    f"👤 Покупатель по заявке #{order_id} (ID: {buyer_id}) "
                    f"подтвердил юз для подписки: {tg_username}"
                ),
            )
        except Exception as exc:
            logger.warning("Failed to forward username to admin %s: %s", admin_id, exc)

    buyer_key = StorageKey(
        bot_id=bot.id,
        chat_id=order["buyer_chat_id"],
        user_id=buyer_id,
    )
    buyer_ctx = FSMContext(storage=state.storage, key=buyer_key)
    await buyer_ctx.clear()

    try:
        await callback.message.edit_reply_markup(reply_markup=None)
    except Exception:
        pass

    await bot.send_message(
        chat_id=order["buyer_chat_id"],
        text=f"✅ Спасибо! Подписка будет оформлена на {tg_username}. Данные успешно переданы администраторам — теперь вы можете зарегистрироваться в OBHOD SPACE.",
        reply_markup=main_keyboard(),
    )
    await callback.answer("Юзернейм подтверждён ✅")


@router.callback_query(F.data.startswith("reject:"))
async def handle_reject(callback: CallbackQuery, bot: Bot, state: FSMContext) -> None:
    register_admin_if_matched(callback.from_user)
    order_id = (callback.data or "").split(":", 1)[1]
    order = store["orders"].get(order_id)
    if not order:
        await callback.answer("Заявка не найдена", show_alert=True)
        return
    if order["status"] != "pending":
        await callback.answer(f"Уже обработано ({order['status']})", show_alert=True)
        return

    order["status"] = "rejected"
    _save_store(store)

    admin_tag = f"@{callback.from_user.username}" if callback.from_user and callback.from_user.username else "админом"
    order["approved_by"] = admin_tag
    _save_store(store)
    for ref in order.get("admin_messages", []):
        try:
            await bot.edit_message_reply_markup(
                chat_id=ref["chat_id"],
                message_id=ref["message_id"],
                reply_markup=None,
            )
            await bot.send_message(
                chat_id=ref["chat_id"],
                text=f"❌ Заявка #{order_id} отклонена ({admin_tag}).",
            )
        except Exception:
            pass

    buyer_key = StorageKey(
        bot_id=bot.id,
        chat_id=order["buyer_chat_id"],
        user_id=order["buyer_id"],
    )
    buyer_ctx = FSMContext(storage=state.storage, key=buyer_key)
    await buyer_ctx.clear()

    await bot.send_message(
        chat_id=order["buyer_chat_id"],
        text="😔 Увы, нет. К сожалению, ваша заявка на подписку была отклонена.",
        reply_markup=main_keyboard(),
    )
    await callback.answer("Заявка отклонена ❌")


@router.message(OrderFlow.waiting_tg_username)
async def handle_buyer_username(message: Message, state: FSMContext, bot: Bot) -> None:
    register_admin_if_matched(message.from_user)
    tg_username = (message.text or "").strip()
    if not tg_username:
        await message.answer("Пожалуйста, отправьте текстом ваш @username в Telegram.")
        return

    data = await state.get_data()
    order_id = data.get("order_id", "—")
    buyer_id = message.from_user.id if message.from_user else 0
    order = store["orders"].get(order_id, {})

    await sync_approved_tg_user(tg_username, str(order_id), order.get("approved_by", ""))

    for admin_id in get_admin_chat_ids():
        try:
            await bot.send_message(
                chat_id=admin_id,
                text=(
                    f"👤 Покупатель по заявке #{order_id} (ID: {buyer_id}) "
                    f"подтвердил юз для подписки: {tg_username}"
                ),
            )
        except Exception as exc:
            logger.warning("Failed to forward username to admin %s: %s", admin_id, exc)

    await state.clear()
    await message.answer(
        f"✅ Спасибо! Подписка будет оформлена на {tg_username}. Данные успешно переданы администраторам — теперь вы можете зарегистрироваться в OBHOD SPACE.",
        reply_markup=main_keyboard(),
    )


@router.callback_query(F.data.startswith("pwdreset:"))
async def handle_pwd_reset_click(
    callback: CallbackQuery, state: FSMContext
) -> None:
    register_admin_if_matched(callback.from_user)
    token = (callback.data or "").split(":", 1)[1]
    try:
        conn = sqlite3.connect(str(OBHOD_DB_PATH))
        conn.row_factory = sqlite3.Row
        row = conn.execute(
            "SELECT * FROM password_resets WHERE token = ? AND status = 'pending'",
            (token,),
        ).fetchone()
        conn.close()
    except Exception:
        row = None

    if not row:
        await callback.answer("Ссылка для смены пароля устарела или уже использована", show_alert=True)
        return

    await state.set_state(OrderFlow.waiting_new_password)
    await state.update_data(reset_token=token, reset_uname=row["tg_username"])
    try:
        await callback.message.edit_reply_markup(reply_markup=None)
    except Exception:
        pass
    await callback.message.answer("Введите новый пароль (минимум 6 символов):")
    await callback.answer()


@router.message(OrderFlow.waiting_new_password)
async def handle_new_password_input(message: Message, state: FSMContext) -> None:
    register_admin_if_matched(message.from_user)
    new_pwd = (message.text or "").strip()
    if len(new_pwd) < 6:
        await message.answer("Пароль должен быть не короче 6 символов. Введите другой пароль:")
        return

    data = await state.get_data()
    token = data.get("reset_token", "")
    uname = data.get("reset_uname", "")
    pwd_hash = hashlib.sha256(f"hq-work-commercial-v1:{new_pwd}".encode("utf-8")).hexdigest()

    try:
        conn = sqlite3.connect(str(OBHOD_DB_PATH))
        conn.execute(
            "UPDATE users SET password_hash = ? WHERE lower(tg_username) = ? OR lower(email) = ?",
            (pwd_hash, uname, uname),
        )
        conn.execute("UPDATE password_resets SET status = 'done' WHERE token = ?", (token,))
        conn.commit()
        conn.close()
    except Exception as exc:
        logger.warning("Password reset DB update failed: %s", exc)
        await message.answer("Не удалось обновить пароль. Попробуйте позже.")
        return

    await state.clear()
    await message.answer(
        f"✅ Пароль для @{uname} успешно изменён! Теперь вы можете войти в OBHOD SPACE.",
        reply_markup=main_keyboard(),
    )


@router.message()
async def fallback_handler(message: Message) -> None:
    register_admin_if_matched(message.from_user)
    await message.answer(
        "ℹ️ Пожалуйста, выберите нужное действие с помощью кнопок на клавиатуре ниже:",
        reply_markup=main_keyboard(),
    )


async def main() -> None:
    if not BOT_TOKEN:
        raise RuntimeError("Не задан BOT_TOKEN в c:\\hqos\\tg_bot\\.env")
    bot = Bot(token=BOT_TOKEN)
    dp = Dispatcher(storage=MemoryStorage())
    dp.include_router(router)
    logger.info("Telegram subscription bot started.")
    await dp.start_polling(bot)


if __name__ == "__main__":
    asyncio.run(main())
