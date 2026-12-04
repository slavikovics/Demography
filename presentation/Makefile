TEX = xelatex -interaction=nonstopmode -halt-on-error

.PHONY: all preview clean

all: main.pdf

main.pdf: main.tex theme.tex slides/01_intro_arch.tex slides/02_math_models.tex slides/03_ui_results.tex
	$(TEX) main.tex
	$(TEX) main.tex

preview: main.pdf
	mkdir -p preview
	pdftoppm -png -r 150 main.pdf preview/slide

clean:
	rm -rf main.aux main.log main.nav main.out main.snm main.toc main.vrb preview
