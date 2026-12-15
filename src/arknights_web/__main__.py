"""python -m arknights_web 启动服务。"""

import os

import uvicorn

if __name__ == "__main__":
    host = os.environ.get("ARKNIGHTS_HOST", "127.0.0.1")
    port = int(os.environ.get("ARKNIGHTS_PORT", "8000"))
    uvicorn.run("arknights_web.app:app", host=host, port=port)
