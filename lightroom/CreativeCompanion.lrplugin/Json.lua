--[[ A small JSON encoder and decoder: enough for the companion's replies. ]]

local Json = {}

local escapes = { ['"'] = '\\"', ["\\"] = "\\\\", ["\b"] = "\\b", ["\f"] = "\\f", ["\n"] = "\\n", ["\r"] = "\\r", ["\t"] = "\\t" }

local function encodeString(s)
  return '"' .. s:gsub('[%c"\\]', function(c)
    return escapes[c] or string.format("\\u%04x", c:byte())
  end) .. '"'
end

local function isArray(t)
  local n = 0
  for k in pairs(t) do
    if type(k) ~= "number" then return false end
    n = n + 1
  end
  return n == #t
end

function Json.encode(value)
  local kind = type(value)
  if value == nil or value == Json.null then return "null" end
  if kind == "boolean" then return value and "true" or "false" end
  if kind == "number" then
    if value ~= value or value == math.huge or value == -math.huge then return "null" end
    return string.format("%.14g", value)
  end
  if kind == "string" then return encodeString(value) end
  if kind == "table" then
    if value.__array then return "[]" end
    local parts = {}
    if next(value) ~= nil and isArray(value) then
      for _, item in ipairs(value) do parts[#parts + 1] = Json.encode(item) end
      return "[" .. table.concat(parts, ",") .. "]"
    end
    for key, item in pairs(value) do
      parts[#parts + 1] = encodeString(tostring(key)) .. ":" .. Json.encode(item)
    end
    return "{" .. table.concat(parts, ",") .. "}"
  end
  error("Cannot encode a " .. kind)
end

--- An empty list that encodes as [] rather than {}.
function Json.emptyArray()
  return { __array = true }
end

Json.null = setmetatable({}, { __tostring = function() return "null" end })

local function skip(s, i)
  local _, finish = s:find("^[ \n\r\t]*", i)
  return finish + 1
end

local decodeValue

local function decodeString(s, i)
  local out, j = {}, i + 1
  while true do
    local c = s:sub(j, j)
    if c == "" then error("Unterminated string") end
    if c == '"' then return table.concat(out), j + 1 end
    if c == "\\" then
      local n = s:sub(j + 1, j + 1)
      local simple = { b = "\b", f = "\f", n = "\n", r = "\r", t = "\t", ['"'] = '"', ["\\"] = "\\", ["/"] = "/" }
      if simple[n] then
        out[#out + 1] = simple[n]
        j = j + 2
      elseif n == "u" then
        local code = tonumber(s:sub(j + 2, j + 5), 16) or 63
        if code < 0x80 then
          out[#out + 1] = string.char(code)
        elseif code < 0x800 then
          out[#out + 1] = string.char(0xC0 + math.floor(code / 0x40), 0x80 + code % 0x40)
        else
          out[#out + 1] = string.char(0xE0 + math.floor(code / 0x1000), 0x80 + math.floor(code / 0x40) % 0x40, 0x80 + code % 0x40)
        end
        j = j + 6
      else
        error("Bad escape")
      end
    else
      out[#out + 1] = c
      j = j + 1
    end
  end
end

decodeValue = function(s, i)
  i = skip(s, i)
  local c = s:sub(i, i)
  if c == "{" then
    local result = {}
    i = skip(s, i + 1)
    if s:sub(i, i) == "}" then return result, i + 1 end
    while true do
      local key
      key, i = decodeString(s, skip(s, i))
      i = skip(s, i)
      if s:sub(i, i) ~= ":" then error("Expected :") end
      result[key], i = decodeValue(s, i + 1)
      i = skip(s, i)
      local d = s:sub(i, i)
      if d == "}" then return result, i + 1 end
      if d ~= "," then error("Expected , or }") end
      i = i + 1
    end
  elseif c == "[" then
    local result = {}
    i = skip(s, i + 1)
    if s:sub(i, i) == "]" then return result, i + 1 end
    while true do
      result[#result + 1], i = decodeValue(s, i)
      i = skip(s, i)
      local d = s:sub(i, i)
      if d == "]" then return result, i + 1 end
      if d ~= "," then error("Expected , or ]") end
      i = i + 1
    end
  elseif c == '"' then
    return decodeString(s, i)
  elseif s:sub(i, i + 3) == "true" then
    return true, i + 4
  elseif s:sub(i, i + 4) == "false" then
    return false, i + 5
  elseif s:sub(i, i + 3) == "null" then
    return nil, i + 4
  else
    local number = s:match("^-?%d+%.?%d*[eE]?[-+]?%d*", i)
    if not number or number == "" then error("Unexpected character") end
    return tonumber(number), i + #number
  end
end

--- Decodes JSON text. Returns nil and a message when it cannot.
function Json.decode(text)
  if type(text) ~= "string" or text == "" then return nil, "Empty reply" end
  local ok, value = pcall(function() return (decodeValue(text, 1)) end)
  if ok then return value end
  return nil, value
end

return Json
