"""python -m arknights_web 启动服务。"""

import ctypes
import os
import sys

import uvicorn


def _enable_windows_ansi() -> bool:
    """在 Windows 控制台尝试开启 VT100 彩色输出；不支持时返回 False 以关闭 ANSI 转义符。"""
    if sys.platform != "win32":
        return sys.stdout.isatty()
    if not sys.stdout.isatty():
        return False
    try:
        kernel32 = ctypes.windll.kernel32
        handle = kernel32.GetStdHandle(-11)  # STD_OUTPUT_HANDLE
        if handle in (0, -1):
            return False
        mode = ctypes.c_uint32()
        if not kernel32.GetConsoleMode(handle, ctypes.byref(mode)):
            return False
        enable_vt = 0x0004  # ENABLE_VIRTUAL_TERMINAL_PROCESSING
        if mode.value & enable_vt:
            return True
        return bool(kernel32.SetConsoleMode(handle, mode.value | enable_vt))
    except Exception:
        return False


if __name__ == "__main__":
    host = os.environ.get("ARKNIGHTS_HOST", "127.0.0.1")
    port = int(os.environ.get("ARKNIGHTS_PORT", "8000"))
    use_colors = _enable_windows_ansi()
    uvicorn.run("arknights_web.app:app", host=host, port=port, use_colors=use_colors)
