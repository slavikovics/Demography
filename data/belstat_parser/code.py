class Code:
    def __init__(self, code_id, urn, name, name_ru, name_en, parent_id):
        self.code_id = code_id
        self.urn = urn
        self.name = name
        self.name_ru = name_ru
        self.name_en = name_en
        self.parent_id = parent_id
        self.parent = None

    def __str__(self):
        if self.parent is None:
            return f'Code "{self.name_en}", id: "{self.code_id}".'
        return f'Code "{self.name_en}", id: "{self.code_id}". --> Parent: "{str(self.parent)}"'

    def resolve_parent(self, codes_by_id):
        if self.parent_id is None:
            return

        parent = codes_by_id.get(self.parent_id)
        if parent is None:
            raise ValueError(
                f"Failed to resolve parent {self.parent_id} for code: {self.name_en}, id: {self.code_id}"
            )
        self.parent = parent

    @staticmethod
    def build_code(code):
        try:
            code_id = code["id"]
            urn = code["urn"]
            name = code["name"]
            names = code.get("names", {})
            name_ru = names.get("ru", "N/A")
            name_en = names.get("en", "N/A")
            parent_id = code.get("parent")
            if parent_id is not None and str(parent_id) == "":
                parent_id = None
            return Code(code_id, urn, name, name_ru, name_en, parent_id)
        except (KeyError, TypeError) as exc:
            raise ValueError(f"Failed to parse code: {code}") from exc

    @staticmethod
    def transform_concept_id(concept_id):
        return "CL_" + concept_id

    @staticmethod
    def build_all_codes_for_concept(code_lists, concept_id):
        target_id = Code.transform_concept_id(concept_id)
        for code_list in code_lists:
            if code_list.get("id") != target_id:
                continue

            codes = [Code.build_code(code) for code in code_list.get("codes", [])]
            codes_by_id = {c.code_id: c for c in codes}
            for code in codes:
                code.resolve_parent(codes_by_id)
            return codes
        return None
