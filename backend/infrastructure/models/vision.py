"""Small, anonymous inputs for comparing Commons thumbnails in a single frame."""
from io import BytesIO

from PIL import Image, ImageDraw, ImageFont
from pydantic import BaseModel, ConfigDict


class PhotoChoice(BaseModel):
    model_config = ConfigDict(strict=True)
    index: int


def contact_sheet(images: list[bytes]) -> bytes:
    if not 1 <= len(images) <= 3:
        raise ValueError("Expected one to three photos")
    sheet = Image.new("RGB", (352 * len(images), 298), "white")
    draw = ImageDraw.Draw(sheet)
    for i, raw in enumerate(images):
        try:
            image = Image.open(BytesIO(raw), formats=("JPEG", "PNG", "WEBP"))
        except Image.DecompressionBombError as error:
            raise ValueError("Oversized thumbnail") from error
        with image as img:
            if img.width * img.height > 2_000_000 or getattr(img, "is_animated", False):
                raise ValueError("Expected a still thumbnail")
            img.thumbnail((344, 250))
            x = i * 352 + 176
            sheet.paste(img.convert("RGB"), (x - img.width // 2, 128 - img.height // 2))
            draw.text((x, 274), str(i + 1), font=ImageFont.load_default(size=30), fill="black", anchor="mm")
    out = BytesIO()
    sheet.save(out, format="JPEG", quality=88)
    return out.getvalue()
