<#
.SYNOPSIS
    《明日方舟资料库》一键增量部署脚本（Windows -> 云服务器）。
.DESCRIPTION
    默认仅构建前端并同步代码与静态产物（约 1.1 MB，3-5 秒上线）。
    按需附加参数同步数据库或增量同步立绘缓存：
      .\deploy.ps1              # 日常改前后端：构建 web/dist 并同步代码与前端
      .\deploy.ps1 -WithData    # 更新数据库后：额外同步 SQLite 与头像
      .\deploy.ps1 -WithIllusts # 增量同步本地新增的 AVIF 立绘缓存
      .\deploy.ps1 -All         # 首次完整部署：代码 + 前端 + 数据库 + 立绘
#>

param(
    [string]$RemoteHost = "my-server",
    [string]$RemoteDir = "/opt/arknights-db",
    [int]$Port = 7999,
    [string]$PublicIp = "124.223.208.147",
    [switch]$SkipBuild,
    [switch]$WithData,
    [switch]$WithIllusts,
    [switch]$All,
    [switch]$Interactive
)

$ErrorActionPreference = "Stop"

if ($Interactive) {
    Write-Host "========================================" -ForegroundColor Cyan
    Write-Host "  明日方舟干员资料库 - 一键部署上线" -ForegroundColor Cyan
    Write-Host "========================================" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "  [1] 仅构建前端并同步代码与静态产物（默认，约 3-5 秒）"
    Write-Host "  [2] 额外同步 SQLite 数据库与头像（-WithData）"
    Write-Host "  [3] 额外增量同步本地立绘缓存（-WithIllusts）"
    Write-Host "  [4] 完整部署：代码 + 前端 + 数据库 + 立绘（-All）"
    Write-Host "  [0] 取消退出"
    Write-Host ""
    $choice = (Read-Host "请选择部署模式 [1/2/3/4/0，直接回车默认 1]").Trim()
    if ([string]::IsNullOrEmpty($choice)) { $choice = "1" }
    switch ($choice) {
        "0" { Write-Host "已取消部署。" -ForegroundColor DarkGray; exit 0 }
        "1" { }
        "2" { $WithData = $true }
        "3" { $WithIllusts = $true }
        "4" { $All = $true }
        default {
            Write-Host "[错误] 无效选项: $choice" -ForegroundColor Red
            exit 1
        }
    }
    Write-Host ""
}

if ($All) {
    $WithData = $true
    $WithIllusts = $true
}

$RepoRoot = $PSScriptRoot
Push-Location $RepoRoot

function Invoke-RemoteBash {
    param([string]$ScriptText)
    $lf = $ScriptText -replace "`r`n", "`n"
    $lf | ssh.exe -T -o BatchMode=yes -o ConnectTimeout=10 $RemoteHost bash -s
    if ($LASTEXITCODE -ne 0) {
        throw "远端执行失败 (exit=$LASTEXITCODE)"
    }
}

try {
    $sw = [System.Diagnostics.Stopwatch]::StartNew()

    # 1. 构建前端
    if (-not $SkipBuild) {
        Write-Host "[1/4] 构建前端 (web/dist)..." -ForegroundColor Cyan
        Push-Location (Join-Path $RepoRoot "web")
        try {
            npm run build
            if ($LASTEXITCODE -ne 0) {
                throw "前端构建失败"
            }
        }
        finally {
            Pop-Location
        }
    }
    else {
        Write-Host "[1/4] 跳过前端构建 (-SkipBuild)" -ForegroundColor DarkGray
    }

    if (-not (Test-Path (Join-Path $RepoRoot "web\dist\index.html"))) {
        throw "未找到 web/dist/index.html，请勿使用 -SkipBuild 或先运行 npm run build"
    }

    # 2. 同步代码与前端产物（使用 cmd /c 走纯字节流管道，规避 PS5.1 文本管道损坏二进制）
    Write-Host "[2/4] 同步代码、配置与前端产物..." -ForegroundColor Cyan
    $codeCmd = "tar.exe -czf - --exclude=__pycache__ --exclude=*.pyc src pyproject.toml overrides web/dist | ssh.exe -T -o BatchMode=yes -o ConnectTimeout=10 $RemoteHost ""mkdir -p $RemoteDir && tar -xzf - -C $RemoteDir"""
    cmd.exe /c $codeCmd
    if ($LASTEXITCODE -ne 0) {
        throw "代码与前端同步失败 (exit=$LASTEXITCODE)"
    }

    # 3. 按需同步数据库与头像
    if ($WithData) {
        Write-Host "[3/4] 校验并同步数据库与头像..." -ForegroundColor Cyan
        $dbTargets = @()
        foreach ($dbName in @("dist/arknights.sqlite", "dist/arknights_stories.sqlite")) {
            $fullDb = Join-Path $RepoRoot $dbName
            if (Test-Path $fullDb) {
                $dbTargets += $dbName
            }
        }
        if ($dbTargets.Count -eq 0) {
            throw "dist/ 下未找到任何 .sqlite 数据库文件"
        }

        # 将 WAL 日志刷回主库文件，避免仅传主库时丢失最新写入
        $pyCheckpoint = @'
import sqlite3, sys
for p in sys.argv[1:]:
    conn = sqlite3.connect(p, timeout=5.0)
    conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    conn.close()
print("WAL checkpoint OK:", ", ".join(sys.argv[1:]))
'@
        $pyCheckpoint | python - @dbTargets
        if ($LASTEXITCODE -ne 0) {
            throw "SQLite WAL checkpoint 失败，请先确认本地没有进程正在写入数据库"
        }

        $packItems = @($dbTargets)
        if (Test-Path (Join-Path $RepoRoot "dist\avatars")) {
            $packItems += "dist/avatars"
        }
        $packArg = ($packItems -join " ")
        $dataCmd = "tar.exe -czf - $packArg | ssh.exe -T -o BatchMode=yes -o ConnectTimeout=10 $RemoteHost ""rm -f $RemoteDir/dist/*.sqlite-wal $RemoteDir/dist/*.sqlite-shm && mkdir -p $RemoteDir/dist && tar -xzf - -C $RemoteDir"""
        cmd.exe /c $dataCmd
        if ($LASTEXITCODE -ne 0) {
            throw "数据库与头像同步失败 (exit=$LASTEXITCODE)"
        }
    }
    else {
        Write-Host "[3/4] 跳过数据库同步（如需同步请加 -WithData）" -ForegroundColor DarkGray
    }

    # 4. 按需增量同步立绘缓存
    if ($WithIllusts) {
        Write-Host "[4/4] 扫描并增量同步本地立绘缓存..." -ForegroundColor Cyan
        $illustDir = Join-Path $RepoRoot "data\cache\illusts"
        if (Test-Path $illustDir) {
            $remoteListRaw = ssh.exe -T -o BatchMode=yes -o ConnectTimeout=10 $RemoteHost "mkdir -p $RemoteDir/data/cache/illusts && ls -1 $RemoteDir/data/cache/illusts"
            if ($LASTEXITCODE -ne 0) {
                throw "获取远端立绘列表失败"
            }
            $remoteSet = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
            foreach ($line in $remoteListRaw) {
                $trimmed = "$line".Trim()
                if ($trimmed) {
                    [void]$remoteSet.Add($trimmed)
                }
            }

            $missingRel = New-Object System.Collections.Generic.List[string]
            Get-ChildItem -Path $illustDir -File -Filter "*.avif" | ForEach-Object {
                if (-not $remoteSet.Contains($_.Name)) {
                    $missingRel.Add("data/cache/illusts/$($_.Name)")
                }
            }

            if ($missingRel.Count -eq 0) {
                Write-Host "      远端立绘缓存已是最新，无需上传。" -ForegroundColor Green
            }
            else {
                Write-Host "      需要上传 $($missingRel.Count) 张新增立绘..." -ForegroundColor Yellow
                $tmpList = [System.IO.Path]::GetTempFileName()
                try {
                    $utf8NoBom = New-Object System.Text.UTF8Encoding $false
                    [System.IO.File]::WriteAllLines($tmpList, $missingRel, $utf8NoBom)
                    # AVIF 已是高压缩格式，直接 tar 传输免去 gzip 额外 CPU 耗时
                    $illustCmd = "tar.exe -cf - -T ""$tmpList"" | ssh.exe -T -o BatchMode=yes -o ConnectTimeout=10 $RemoteHost ""tar -xf - -C $RemoteDir"""
                    cmd.exe /c $illustCmd
                    if ($LASTEXITCODE -ne 0) {
                        throw "立绘增量同步失败 (exit=$LASTEXITCODE)"
                    }
                }
                finally {
                    Remove-Item $tmpList -Force -ErrorAction SilentlyContinue
                }
            }
        }
        else {
            Write-Host "      本地暂无 data/cache/illusts 目录，跳过。" -ForegroundColor DarkGray
        }
    }
    else {
        Write-Host "[4/4] 跳过立绘同步（如需同步请加 -WithIllusts）" -ForegroundColor DarkGray
    }

    # 5. 重启远端服务并执行健康检查
    Write-Host "[5/5] 重启线上服务并健康检查..." -ForegroundColor Cyan
    $restartScript = @"
set -e
systemctl restart arknights-db
for i in 1 2 3 4 5 6 7 8 9 10; do
  if systemctl is-active --quiet arknights-db && curl -fsS "http://127.0.0.1:${Port}/api/meta" >/dev/null 2>&1; then
    echo "SERVICE_ACTIVE"
    curl -fsS "http://127.0.0.1:${Port}/api/meta"
    echo ""
    exit 0
  fi
  sleep 1
done
echo "SERVICE_FAILED"
journalctl -u arknights-db -n 30 --no-pager || true
exit 1
"@
    Invoke-RemoteBash $restartScript

    $sw.Stop()
    Write-Host ""
    Write-Host "部署成功！总耗时: $([math]::Round($sw.Elapsed.TotalSeconds, 1))s" -ForegroundColor Green
    Write-Host "公网访问地址: http://${PublicIp}:${Port}" -ForegroundColor Green
}
finally {
    Pop-Location
}
