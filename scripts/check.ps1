$ErrorActionPreference = 'Stop'
$project = 'instagram-poster-check-' + [guid]::NewGuid().ToString('N').Substring(0,8)
function Compose {
  & docker --context kiri compose -p $project @args
  if ($LASTEXITCODE -ne 0) { throw "Integration Compose command failed with exit code $LASTEXITCODE." }
}
try {
  Compose up --no-build -d --wait web redis api
  Compose cp tests/test_upload_quality.py api:/tmp/test_upload_quality.py
  Compose exec -T -e PYTHONPATH=/srv api python /tmp/test_upload_quality.py
  Compose cp tests/test_workflow.py api:/tmp/test_workflow.py
  $env:POSTER_TEST_PASSWORD = (Get-Content -Raw -LiteralPath .poster/dashboard-password.txt).Trim()
  Compose exec -T -e POSTER_ISOLATED_TEST=1 -e POSTER_TEST_PASSWORD -e PYTHONPATH=/srv api python /tmp/test_workflow.py
  Compose restart web redis api
  Compose up --no-build -d --wait web redis api
  Compose exec -T -e POSTER_ISOLATED_TEST=1 -e PYTHONPATH=/srv api python /tmp/test_workflow.py --verify-restart
  Compose up --no-build -d --wait beat
  Compose exec -T -d -e POSTER_ISOLATED_TEST=1 -e PYTHONPATH=/srv api python /tmp/test_workflow.py --simulate-worker
  Compose exec -T -e POSTER_ISOLATED_TEST=1 -e PYTHONPATH=/srv api python /tmp/test_workflow.py --verify-dispatch
} finally {
  Remove-Item Env:POSTER_TEST_PASSWORD -ErrorAction SilentlyContinue
  Compose down -v
}
