// A stand-in for the version menu's script, which the docs host serves at /_docs/menu.js and this
// repository does not have. It marks each element the menu would fill with the product and version
// it names, which is what the kit's tests can check of the tag and the element.
for (const place of document.querySelectorAll("[data-jamfox-versions]")) {
  place.dataset.found = `${place.dataset.product} ${place.dataset.version}`;
}
