#requires -Version 7.0
[CmdletBinding()]
param(
  [string]$Version = "0.1.0",
  [string]$Image = "jjswaste/jjs-course-site"
)

$ErrorActionPreference = "Stop"

# $PSScriptRoot is site/scripts/; one level up is the site/ build context.
$siteDir = Split-Path -Parent $PSScriptRoot

Write-Host "Building $Image`:$Version (linux/amd64) from $siteDir"
docker build --platform linux/amd64 -t "${Image}:${Version}" $siteDir

Write-Host "Pushing $Image`:$Version to Docker Hub"
docker push "${Image}:${Version}"

Write-Host "Done. Deploy on the server with: docker compose pull && docker compose up -d"
