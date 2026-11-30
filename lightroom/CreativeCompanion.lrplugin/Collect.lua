--[[ Reads what the photographer did with a photo. Nothing here leaves Lightroom by itself. ]]

local Json = require "Json"

local Collect = {}

local function number(value, default)
  return tonumber(value) or default
end

--- A few plain words about the edit, such as "brighter, cropped". Never the settings themselves.
function Collect.edits(photo)
  local ok, s = pcall(function() return photo:getDevelopSettings() end)
  if not ok or type(s) ~= "table" then return "" end
  local out = {}
  local exposure = number(s.Exposure2012 or s.Exposure, 0)
  if exposure > 0.3 then out[#out + 1] = "brighter" elseif exposure < -0.3 then out[#out + 1] = "darker" end
  if s.ConvertToGrayscale == true then out[#out + 1] = "black and white" end
  local colour = number(s.Vibrance, 0) + number(s.Saturation, 0)
  if colour > 15 then out[#out + 1] = "richer colour" elseif colour < -15 then out[#out + 1] = "softer colour" end
  local cropped = number(s.CropLeft, 0) > 0.001 or number(s.CropTop, 0) > 0.001
    or number(s.CropRight, 1) < 0.999 or number(s.CropBottom, 1) < 0.999 or number(s.CropAngle, 0) ~= 0
  if cropped then out[#out + 1] = "cropped" end
  return table.concat(out, ", ")
end

function Collect.id(photo)
  return photo:getRawMetadata("uuid")
end

--- True for the photos worth sending a copy of: picks and 4 or 5 stars.
function Collect.worthSending(photo)
  local pick = photo:getRawMetadata("pickStatus")
  return pick == 1 or (number(photo:getRawMetadata("rating"), 0) >= 4)
end

--- A metadata field, or nil when this Lightroom version doesn't have it.
local function field(photo, key, raw)
  local ok, value = pcall(function()
    if raw then return photo:getRawMetadata(key) end
    return photo:getFormattedMetadata(key)
  end)
  if ok and value ~= nil and value ~= "" then return value end
  return nil
end

--- When it was taken and the place the photographer typed in. Never GPS.
local function place(photo)
  local p = {
    venue = field(photo, "location"),
    city = field(photo, "city"),
    region = field(photo, "stateProvince"),
    country = field(photo, "country"),
  }
  if p.venue or p.city or p.region or p.country then return p end
  return nil
end

--- One photo as the companion expects it.
function Collect.describe(photo, seconds)
  local keywords = {}
  for _, keyword in ipairs(photo:getRawMetadata("keywords") or {}) do
    keywords[#keywords + 1] = keyword:getName()
  end
  local pick = photo:getRawMetadata("pickStatus")
  local label = photo:getRawMetadata("colorNameForLabel")
  return {
    lrId = Collect.id(photo),
    name = photo:getFormattedMetadata("fileName") or "",
    rating = number(photo:getRawMetadata("rating"), 0),
    pick = pick == 1 and "pick" or (pick == -1 and "reject" or Json.null),
    label = (type(label) == "string" and label ~= "none") and label or "",
    keywords = #keywords > 0 and keywords or Json.emptyArray(),
    caption = photo:getFormattedMetadata("caption") or "",
    title = photo:getFormattedMetadata("title") or "",
    edits = Collect.edits(photo),
    seconds = seconds or 0,
    taken = tonumber(field(photo, "dateTimeOriginal", true)),
    place = place(photo),
  }
end

return Collect
