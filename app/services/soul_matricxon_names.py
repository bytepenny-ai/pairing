"""Short route names for Matricxon models (services/soul_matricxon_sync.py)."""

import re


class ShortNames:
    """Short, readable route names for Matricxon's model names: the file name without its path, quantization and
    "-GGUF", in lower case. Two models with the same short name both keep only their full names."""

    QUANT = re.compile(r"[-_.](i?q\d[\w]*|f16|bf16|f32|gguf)$", re.IGNORECASE)

    @classmethod
    def of(cls, model: str) -> str:
        if "/" not in model:  # already short, like "qwen3:8b"
            return model.lower()
        last = model.rsplit("/", 1)[-1]  # "Qwen3.5-4B-GGUF:Qwen3.5-4B-Q4_K_M" in "hf.co/unsloth/..."
        name = last.rsplit(":", 1)[-1]  # the file part, when the name has one
        while cls.QUANT.search(name):
            name = cls.QUANT.sub("", name)
        return name.lower()

    @classmethod
    def for_models(cls, models: list[str]) -> dict[str, str]:
        """model -> short name, for the models whose short name is unique and differs from the full one."""
        shorts = {model: cls.of(model) for model in models}
        counts: dict[str, int] = {}
        for short in shorts.values():
            counts[short] = counts.get(short, 0) + 1
        taken = set(models)
        return {m: s for m, s in shorts.items() if s and s != m and counts[s] == 1 and s not in taken}
