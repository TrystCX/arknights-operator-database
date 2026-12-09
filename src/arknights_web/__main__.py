"""python -m arknights_web 启动开发服务器。"""

import uvicorn

if __name__ == "__main__":
    uvicorn.run("arknights_web.app:app", host="127.0.0.1", port=8000)
