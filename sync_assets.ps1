<#
.SYNOPSIS
    《明日方舟干员资料库》立绘资源增量同步上传工具（带实时进度条）。
.DESCRIPTION
    将本机缓存的「官方高清原图 PNG」与半身锚点表增量同步至云服务器。
    比对远端文件名与字节大小：已一致的自动跳过，新增或升级为更高清版本的自动覆盖，
    支持断点续传与实时进度条 / 速率 / 剩余时间显示。
#>

param(
    [string]$RemoteHost = "my-server",
    [string]$RemoteDir = "/opt/arknights-db",
    [int]$Port = 7999,
    [ValidateSet("", "raw", "all")]
    [string]$Mode = "",
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$RepoRoot = $PSScriptRoot
Push-Location $RepoRoot

function Format-Size {
    param([long]$Bytes)
    if ($Bytes -ge 1GB) { return ("{0:N2} GB" -f ($Bytes / 1GB)) }
    if ($Bytes -ge 1MB) { return ("{0:N1} MB" -f ($Bytes / 1MB)) }
    return ("{0:N0} KB" -f ($Bytes / 1KB))
}

function Get-LocalStats {
    param([string]$Dir, [string]$Filter)
    if (-not (Test-Path $Dir)) { return @{ Count = 0; Bytes = [long]0 } }
    $files = Get-ChildItem -LiteralPath $Dir -File -Filter $Filter
    $sum = [long]0
    foreach ($f in $files) { $sum += $f.Length }
    return @{ Count = $files.Count; Bytes = $sum }
}

try {
    Write-Host "============================================================" -ForegroundColor Cyan
    Write-Host "  明日方舟干员资料库 - 立绘资源同步上传云服务器" -ForegroundColor Cyan
    Write-Host "============================================================" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "【这个工具是干什么的？】" -ForegroundColor Yellow
    Write-Host "  1. 将本机缓存的高清立绘图片上传到云服务器 (${RemoteHost}:${RemoteDir})"
    Write-Host "  2. 自动比对「文件名 + 字节大小」，一样的跳过，新增/升级过的覆盖上传"
    Write-Host "  3. 支持 Ctrl+C 中断，已传完的文件会保留，下次双击自动断点续传"
    Write-Host "  4. 上传后，线上玩家点开大图可直接秒开官方最高清原图，不用等回源"
    Write-Host ""

    $rawDir = Join-Path $RepoRoot "data\cache\illusts_raw"
    $focusPath = Join-Path $RepoRoot "overrides\illust_focus.json"

    $rawStats = Get-LocalStats -Dir $rawDir -Filter "*.png"
    Write-Host ("【本机现有资源】") -ForegroundColor Green
    Write-Host ("  - 官方高清原图 PNG : {0} 张  ({1})" -f $rawStats.Count, (Format-Size $rawStats.Bytes))
    if (Test-Path $focusPath) {
        $fSize = (Get-Item -LiteralPath $focusPath).Length
        Write-Host ("  - 半身锚点表 JSON  : 已就绪 ({0})" -f (Format-Size $fSize))
    }
    Write-Host ""

    if ([string]::IsNullOrEmpty($Mode)) {
        Write-Host "请选择要执行的同步操作：" -ForegroundColor Cyan
        Write-Host "  [1] 仅上传「官方高清原图 PNG」"
        Write-Host "  [2] 上传「官方高清原图 PNG + 半身锚点表」（推荐，默认）"
        Write-Host "  [3] 仅检测本机与服务器的差异清单（只检查，不上传）"
        Write-Host "  [0] 取消退出"
        Write-Host ""
        $choice = (Read-Host "请输入编号 [1/2/3/0，直接回车默认 2]").Trim()
        if ([string]::IsNullOrEmpty($choice)) { $choice = "2" }
        switch ($choice) {
            "0" { Write-Host "已取消操作。" -ForegroundColor DarkGray; exit 0 }
            "1" { $Mode = "raw" }
            "2" { $Mode = "all" }
            "3" { $Mode = "all"; $DryRun = $true }
            default {
                Write-Host "[错误] 无效选项: $choice" -ForegroundColor Red
                exit 1
            }
        }
        Write-Host ""
    }

    $syncRaw = ($Mode -eq "raw" -or $Mode -eq "all")
    $syncFocus = ($Mode -eq "all" -and (Test-Path $focusPath))

    Write-Host "[1/3] 正在连接服务器并比对文件差异（文件名 + 字节大小）..." -ForegroundColor Cyan

    $pyScript = @'
import os
import subprocess
import sys
import tarfile
import time
from pathlib import Path

repo_root = Path(sys.argv[1])
remote_host = sys.argv[2]
remote_dir = sys.argv[3]
port = sys.argv[4]
sync_raw = sys.argv[5] == "1"
sync_focus = sys.argv[6] == "1"
dry_run = sys.argv[7] == "1"

def fmt_bytes(n: int) -> str:
    if n >= 1024 ** 3:
        return f"{n / (1024 ** 3):.2f} GB"
    if n >= 1024 ** 2:
        return f"{n / (1024 ** 2):.1f} MB"
    return f"{n / 1024:.0f} KB"

def fmt_eta(seconds: float) -> str:
    if seconds <= 0 or seconds > 99 * 3600:
        return "--:--"
    m, s = divmod(int(seconds), 60)
    h, m = divmod(m, 60)
    if h > 0:
        return f"{h:d}:{m:02d}:{s:02d}"
    return f"{m:02d}:{s:02d}"

# 1) 查询远端现有文件及字节大小
remote_probe = (
    f"mkdir -p '{remote_dir}/data/cache/illusts_raw' '{remote_dir}/overrides'; "
    f"find '{remote_dir}/data/cache/illusts_raw' '{remote_dir}/overrides' "
    f"-maxdepth 1 -type f -exec stat -c '%n|%s' {{}} + 2>/dev/null || true"
)
res = subprocess.run(
    ["ssh.exe", "-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", remote_host, remote_probe],
    capture_output=True,
    text=True,
    encoding="utf-8",
    errors="replace",
)
if res.returncode != 0:
    print(f"[错误] 连接服务器失败: {res.stderr.strip() or res.stdout.strip()}", file=sys.stderr)
    sys.exit(1)

remote_sizes: dict[str, int] = {}
prefix = remote_dir.rstrip("/") + "/"
for line in res.stdout.splitlines():
    if "|" not in line:
        continue
    full_path, sz_str = line.rsplit("|", 1)
    full_path = full_path.strip()
    if full_path.startswith(prefix):
        rel = full_path[len(prefix):]
        try:
            remote_sizes[rel] = int(sz_str.strip())
        except ValueError:
            pass

# 2) 构建待上传差异清单
todo: list[tuple[Path, str, int]] = []
skipped_count = 0

def scan_dir(sub_rel: str, suffix: str) -> None:
    global skipped_count
    local_dir = repo_root / sub_rel
    if not local_dir.exists():
        return
    for p in sorted(local_dir.iterdir()):
        if not p.is_file() or not p.name.endswith(suffix):
            continue
        rel = f"{sub_rel}/{p.name}"
        lsize = p.stat().st_size
        rsize = remote_sizes.get(rel)
        if rsize == lsize:
            skipped_count += 1
        else:
            todo.append((p, rel, lsize))

if sync_raw:
    scan_dir("data/cache/illusts_raw", ".png")
if sync_focus:
    fp = repo_root / "overrides/illust_focus.json"
    if fp.exists():
        rel = "overrides/illust_focus.json"
        lsize = fp.stat().st_size
        if remote_sizes.get(rel) == lsize:
            skipped_count += 1
        else:
            todo.append((fp, rel, lsize))

total_files = len(todo)
total_bytes = sum(sz for _, _, sz in todo)

raw_todo = sum(1 for _, rel, _ in todo if rel.startswith("data/cache/illusts_raw/"))
focus_todo = sum(1 for _, rel, _ in todo if rel.startswith("overrides/"))

print(f"      比对完成：已一致跳过 {skipped_count} 个，待上传 {total_files} 个（共 {fmt_bytes(total_bytes)}）")
print(f"      明细：原图 PNG {raw_todo} 张 | 锚点表 {focus_todo} 个")

if total_files == 0:
    print("\n[完成] 服务器立绘资源已是最新，无需上传。")
    sys.exit(0)

if dry_run:
    print("\n[Dry-Run 预览] 前 15 个待上传文件：")
    for _, rel, sz in todo[:15]:
        state = "覆盖升级" if rel in remote_sizes else "新增上传"
        print(f"  - [{state}] {rel} ({fmt_bytes(sz)})")
    if total_files > 15:
        print(f"  ... 以及其余 {total_files - 15} 个文件")
    print("\n[提示] 当前仅为差异检测模式，未执行实际上传。")
    sys.exit(0)

print("\n[2/3] 开始单连接流式上传（按 Ctrl+C 可随时安全中断，下次自动断点续传）...\n")

remote_unpack = (
    f"mkdir -p '{remote_dir}/data/cache/illusts_raw' '{remote_dir}/overrides' && "
    f"tar -xf - -C '{remote_dir}'"
)
proc = subprocess.Popen(
    ["ssh.exe", "-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=30", remote_host, remote_unpack],
    stdin=subprocess.PIPE,
)

sent_bytes = 0
done_files = 0
t_start = time.monotonic()
last_draw = 0.0
bar_len = 24
chunk_size = 256 * 1024

def draw_progress(cur_name: str, force: bool = False) -> None:
    global last_draw
    now = time.monotonic()
    if not force and (now - last_draw) < 0.15:
        return
    last_draw = now
    elapsed = max(0.001, now - t_start)
    pct = (sent_bytes / total_bytes * 100.0) if total_bytes > 0 else 100.0
    filled = int(round(bar_len * pct / 100.0))
    bar = "█" * filled + "░" * (bar_len - filled)
    speed = sent_bytes / elapsed
    eta = fmt_eta((total_bytes - sent_bytes) / speed) if speed > 1024 else "--:--"
    short_name = cur_name if len(cur_name) <= 28 else ("..." + cur_name[-25:])
    line = (
        f"\r[{bar}] {pct:5.1f}% | {done_files}/{total_files} | "
        f"{fmt_bytes(sent_bytes)} / {fmt_bytes(total_bytes)} | "
        f"{speed / (1024 * 1024):.2f} MB/s | 剩余 {eta} | {short_name}"
    )
    sys.stdout.write(line.ljust(118))
    sys.stdout.flush()

try:
    assert proc.stdin is not None
    with tarfile.open(fileobj=proc.stdin, mode="w|") as tar:
        for path, rel, size in todo:
            st = path.stat()
            info = tarfile.TarInfo(name=rel)
            info.size = st.st_size
            info.mtime = int(st.st_mtime)
            info.mode = 0o644
            # 写入 tar 头
            tar.fileobj.write(info.tobuf(tar.format, tar.encoding, tar.errors))
            # 256KB 分块流式发送并刷新实时进度
            written = 0
            with path.open("rb") as f:
                while True:
                    buf = f.read(chunk_size)
                    if not buf:
                        break
                    tar.fileobj.write(buf)
                    n = len(buf)
                    written += n
                    sent_bytes += n
                    draw_progress(path.name)
            # 补齐 512 字节 tar 块边界
            rem = written % 512
            if rem:
                tar.fileobj.write(b"\0" * (512 - rem))
            done_files += 1
            draw_progress(path.name)
    proc.stdin.close()
    ret = proc.wait()
    draw_progress("完成", force=True)
    print()
    if ret != 0:
        print(f"\n[错误] 远端解压或连接异常退出 (exit={ret})，下次运行将自动断点续传。", file=sys.stderr)
        sys.exit(ret)
except KeyboardInterrupt:
    print("\n\n[已中断] 上传已停止。已完整写入服务器的文件已保留，下次双击本工具会自动跳过并断点续传。")
    try:
        proc.terminate()
    except Exception:
        pass
    sys.exit(130)

elapsed = time.monotonic() - t_start
avg_speed = (sent_bytes / max(0.001, elapsed)) / (1024 * 1024)
print(f"\n[完成] 共上传 {done_files} 个文件 ({fmt_bytes(sent_bytes)})，耗时 {fmt_eta(elapsed)}，均速 {avg_speed:.2f} MB/s")

if focus_todo > 0:
    print("\n[3/3] 检测到已更新锚点表，正在重启线上服务并健康检查...")
    restart_cmd = (
        f"systemctl restart arknights-db && "
        f"for i in 1 2 3 4 5 6 7 8 9 10; do "
        f"  if systemctl is-active --quiet arknights-db && curl -fsS 'http://127.0.0.1:{port}/api/meta' >/dev/null 2>&1; then "
        f"    echo 'SERVICE_OK'; exit 0; "
        f"  fi; sleep 1; "
        f"done; echo 'SERVICE_FAIL'; exit 1"
    )
    r2 = subprocess.run(
        ["ssh.exe", "-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", remote_host, restart_cmd],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if r2.returncode == 0 and "SERVICE_OK" in r2.stdout:
        print("      线上服务重启成功且健康检查通过！")
    else:
        print(f"      [警告] 服务重启或检查异常: {r2.stdout.strip()} {r2.stderr.strip()}", file=sys.stderr)
else:
    print("\n[3/3] 仅更新图片缓存，无需重启线上服务（即传即生效）。")
'@

    $env:PYTHONUTF8 = "1"
    $env:PYTHONIOENCODING = "utf-8"
    $tmpPy = [System.IO.Path]::Combine([System.IO.Path]::GetTempPath(), "ak_sync_assets_$([guid]::NewGuid().ToString('N')).py")
    try {
        [System.IO.File]::WriteAllText($tmpPy, $pyScript, [System.Text.UTF8Encoding]::new($false))
        $pyArgs = @(
            $tmpPy,
            $RepoRoot,
            $RemoteHost,
            $RemoteDir,
            "$Port",
            $(if ($syncRaw) { "1" } else { "0" }),
            $(if ($syncFocus) { "1" } else { "0" }),
            $(if ($DryRun) { "1" } else { "0" })
        )
        python -u @pyArgs
        if ($LASTEXITCODE -ne 0) {
            exit $LASTEXITCODE
        }
    }
    finally {
        Remove-Item -LiteralPath $tmpPy -Force -ErrorAction SilentlyContinue
    }
}
finally {
    Pop-Location
}
