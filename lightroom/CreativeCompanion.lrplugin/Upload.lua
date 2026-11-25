--[[ Makes small JPEG copies with Lightroom's own export and sends them. Never the original files. ]]

local LrExportSession = import "LrExportSession"
local LrFileUtils = import "LrFileUtils"
local LrPathUtils = import "LrPathUtils"

local Api = require "Api"
local Collect = require "Collect"

local Upload = {}

local function folder()
  local path = LrPathUtils.child(LrPathUtils.getStandardFilePath("temp"), "creative-companion")
  LrFileUtils.createAllDirectories(path)
  return path
end

--- Renders one photo with its edits, longest side at most `edge` pixels, without location or camera details.
local function render(photo, edge, name)
  local session = LrExportSession({
    photosToExport = { photo },
    exportSettings = {
      LR_export_destinationType = "specificFolder",
      LR_export_destinationPathPrefix = folder(),
      LR_export_useSubfolder = false,
      LR_collisionHandling = "overwrite",
      LR_renamingTokensOn = true,
      LR_tokens = "{{custom_token}}",
      LR_tokenCustomString = name,
      LR_format = "JPEG",
      LR_jpeg_quality = 0.82,
      LR_export_colorSpace = "sRGB",
      LR_size_doConstrain = true,
      LR_size_doNotEnlarge = true,
      LR_size_resizeType = "longEdge",
      LR_size_maxHeight = edge,
      LR_size_maxWidth = edge,
      LR_size_units = "pixels",
      LR_outputSharpeningOn = false,
      LR_minimizeEmbeddedMetadata = true,
      LR_removeLocationMetadata = true,
      LR_removeFaceMetadata = true,
      LR_useWatermark = false,
      LR_includeVideoFiles = false,
    },
  })
  session:doExportOnCurrentTask()
  for _, rendition in session:renditions() do
    local ok, pathOrMessage = rendition:waitForRender()
    if ok then return pathOrMessage end
    return nil, pathOrMessage
  end
  return nil, "Nothing was exported."
end

--- Sends a copy of one photo to the wedding. Returns true, or nil and why not.
function Upload.send(projectId, photo)
  local id = Collect.id(photo)
  local base = "cc-" .. id:gsub("[^%w-]", "")
  local photoPath, problem = render(photo, 1568, base)
  if not photoPath then return nil, problem end
  local thumbPath = render(photo, 640, base .. "-thumb")
  local name = photo:getFormattedMetadata("fileName") or "photo.jpg"
  local ok, failure = Api.uploadPhoto(projectId, id, (name:gsub("%.%w+$", "")) .. ".jpg", photoPath, thumbPath)
  LrFileUtils.delete(photoPath)
  if thumbPath then LrFileUtils.delete(thumbPath) end
  if not ok then return nil, failure end
  return true
end

return Upload
