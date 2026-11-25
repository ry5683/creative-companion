--[[ The plugin's section in File > Plug-in Manager: where the companion is. ]]

local LrView = import "LrView"

local Settings = require "Settings"

return {
  sectionsForTopOfDialog = function(f, _)
    local prefs = Settings.prefs()
    if not prefs.site or prefs.site == "" then prefs.site = "https://creative-companion.app" end
    return {
      {
        title = "Creative Companion",
        bind_to_object = prefs,
        f:row({
          f:static_text({ title = "Companion address:", alignment = "right", width = LrView.share("label") }),
          f:edit_field({ value = LrView.bind("site"), width_in_chars = 36 }),
        }),
        f:static_text({
          title = "Leave this as https://creative-companion.app unless you run the companion on this Mac (http://localhost:3000).",
          width_in_chars = 60,
          height_in_lines = 2,
        }),
        f:static_text({
          title = "Nothing is recorded until you choose Start session. Only small JPEG copies of picks and 4-star photos are sent, without location data; never RAW files.",
          width_in_chars = 60,
          height_in_lines = 3,
        }),
      },
    }
  end,
}
